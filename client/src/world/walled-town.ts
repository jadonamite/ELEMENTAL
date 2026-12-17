import RAPIER from '@dimforge/rapier3d-compat';
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  HalfFloatType,
  HemisphereLight,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import balance from '../../../shared/balance.json';
import { SANITIZE_SHADER, SHADOW_RADIUS, SharpenPass } from '../env/postprocessing.js';
import { installSpecularAA } from '../env/specular-aa.js';
import { createAoMaterial, WorldBuilder, type Bucket } from './builder.js';
import { skyUniforms, WorldClock } from './clock.js';
import { createEmbers, createFires, createForgeMaterial, createLavaMaterial, createPaperMaterial, createSmoke, createWaterMaterial, createWetMaterial, createWindowMaterial, LightPool, nightness, STEAM, worldTime } from './effects.js';
import { installHaze } from './haze.js';
import { createSky } from './landscape.js';
import { SurfaceLibrary, type Surface } from './materials.js';
import { addTownPhysics } from './town-physics.js';
import { ShapeStream, type ShapeSource } from './shape/stream.js';
import { solidsOf, type Solids } from './shape/solids.js';
import type { Field } from './landscape.js';
import { inTurn, warm } from './warmup.js';
import { ResolutionGovernor } from '../env/resolution.js';
import { createPlants } from './trees.js';
import { FieldPlots } from './field-plots.js';
import { GRADE_SHADER, propKit, type PlaceProps, type Zone } from './zone.js';
import type { Emitter, Post } from './builder.js';

/** How a walled town's light reads through the day: sky and ground colours for the hemisphere, the fog's tints. */
export interface TownLook {
  daySky: Color; duskSky: Color; nightSky: Color;
  dayGround: Color; nightGround: Color;
  dayFog: Color; duskFog: Color; nightFog: Color;
}

/** What a town adds to the walled scene once it is built: moving pieces, and its own handles on the Zone. */
export interface TownExtras {
  /** Each frame, with the point the shadows follow (the hero, once followed). */
  update?(dt: number, focus: Vector3): void;
  hollowGate?: Zone['hollowGate'];
  /** Holds the hero until the ground under them is solid; true when it is. */
  groundStep?(controller: { position: Vector3; place(x: number, y: number, z: number): void }): boolean;
  /** What the ground is made of where the town's own treads do not say. */
  surfaceAt?(x: number, y: number, z: number): Surface | null;
  /** Posts raised during play (houses streamed in), besides the town's own. */
  posts?(): readonly Post[];
  dispose?(): void;
}

export interface WalledTownOptions {
  /** Raises every street, wall and prop into the builder, in town metres. */
  build(b: WorldBuilder): void;
  look: TownLook;
  /** Where the shadows start, before the hero is followed. */
  focus: { x: number; z: number };
  /**
   * Open land round the walls, drawn and walked: its ground meshes and the height field the physics stands on. A town
   * with land is seen from further off, under thinner haze.
   */
  land?(ctx: { surface(name: Surface): Material; water: Material }): { group: Object3D; field: Field; dispose(): void };
  /**
   * The scene's solids as shape sources, given the solids the drawn build made: the same sources the game server
   * stands its room on. Without it the built solids and the land's field go into the world directly.
   */
  shape?(built: Solids): ShapeSource[];
  /** The town has a field of plots in its land, whose buildings the room's `land_plots` draws (see `FieldZone`). */
  plots?: boolean;
  /** How far the camera sees, and how thick the haze is; the defaults suit a town or a town with its land. */
  far?: number;
  fog?: number;
  /** Pieces raised after the town: the portcullis, a turning vane. */
  extras?(ctx: { scene: Scene; world: RAPIER.World; shapes: ShapeStream; surface(name: Surface): Material; material(bucket: Bucket): Material; low: boolean;
    /** Places scanned props (braziers, anvils, barrels) into a group, as the town's own are placed. */
    placeProps: PlaceProps;
    /** Hands the light pool the lights of pieces raised during play, besides the town's own. */
    lights(extra: readonly Emitter[]): void }): TownExtras;
}

/** Cells kept solid round a walled town's focus when its shape is streamed: more than any town's land spans. */
const WHOLE = 16;

/**
 * A walled town as a place to walk: the town raised by `build`, under the same sky, clock and haze as Sindr, with
 * its solids for the hero. Walled towns are walked whole, so there is no streamed land around them. Chromara and
 * the nations' home towns are made with it.
 */
export async function createWalledTown(canvas: HTMLCanvasElement, opts: WalledTownOptions): Promise<Zone> {
  const params = new URLSearchParams(window.location.search);
  const low = params.get('fxQuality') === 'low';
  const clock = new WorldClock(params);
  installHaze();
  installSpecularAA();
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.info.autoReset = false;
  const win = window as unknown as { elements?: { renderer?: WebGLRenderer } };
  win.elements = { ...(win.elements ?? {}), renderer };

  const scene = new Scene();
  const fog = new FogExp2(0xd8cdbd, opts.fog ?? (opts.land ? 0.0009 : 0.0016));
  scene.fog = fog;
  const camera = new PerspectiveCamera(balance.camera.fov, 1, balance.camera.near, opts.far ?? (opts.land ? 4200 : 2400));

  const sky = createSky();
  sky.scale.setScalar(opts.far ? opts.far * 0.85 : opts.land ? 3600 : 1800);
  scene.add(sky);
  const pmrem = new PMREMGenerator(renderer);
  const skyScene = new Scene();
  skyScene.add(createSky({ discs: false }));
  let envTarget = pmrem.fromScene(skyScene, 0, 0.1, 2000, { size: 64 });
  scene.environment = envTarget.texture;
  let bakedNight = nightness.value;
  const rebakeEnv = (): void => {
    if (Math.abs(bakedNight - nightness.value) < 0.05) return;
    bakedNight = nightness.value;
    const next = pmrem.fromScene(skyScene, 0, 0.1, 2000, { size: 64 });
    scene.environment = next.texture;
    envTarget.dispose();
    envTarget = next;
  };

  const sun = new DirectionalLight(0xffffff, 0);
  sun.castShadow = !low;
  sun.shadow.mapSize.set(low ? 512 : 1024, low ? 512 : 1024);
  const span = low ? 25 : 34;
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 260 });
  sun.shadow.radius = SHADOW_RADIUS;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
  scene.add(hemi);
  const look = opts.look;
  const applyHour = (): void => {
    const night = nightness.value, dusk = skyUniforms.uDusk.value * (1 - night);
    sun.color.copy(clock.light.color);
    sun.intensity = clock.light.intensity;
    hemi.color.copy(look.daySky).lerp(look.duskSky, dusk * 0.6).lerp(look.nightSky, night);
    hemi.groundColor.copy(look.dayGround).lerp(look.nightGround, night);
    hemi.intensity = 0.56 - 0.2 * dusk + 0.85 * night;
    fog.color.copy(look.dayFog).lerp(look.duskFog, dusk).lerp(look.nightFog, night);
    scene.environmentIntensity = 0.55 - 0.14 * dusk + 0.1 * night;
    renderer.toneMappingExposure = 1.05 + 0.5 * night;
  };

  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -balance.controller.gravity, z: 0 });
  world.timestep = balance.controller.fixedStep;
  // A walled town is walked whole: with shape sources, every cell of them stays solid (reach past any town's land).
  const shapes = new ShapeStream(world, opts.shape ? { reach: WHOLE } : {});

  const lib = new SurfaceLibrary(renderer, low ? '1k' : '2k');
  const builder = new WorldBuilder({ low });
  opts.build(builder);
  const glows: Record<string, Material> = {
    window: createWindowMaterial(), forge: createForgeMaterial(), lava: createLavaMaterial(), ao: createAoMaterial(),
    wet: createWetMaterial(), water: createWaterMaterial(), fresh_water: createWaterMaterial('fresh'), paper: createPaperMaterial(),
  };
  const city = builder.build((bucket: Bucket) => glows[bucket] ?? lib.get(bucket as Surface));
  scene.add(city);
  const land = opts.land?.({ surface: (name) => lib.get(name), water: glows.fresh_water! }) ?? null;
  if (land) scene.add(land.group);
  if (opts.shape) {
    for (const source of opts.shape(solidsOf(builder))) shapes.addSource(source);
    shapes.update([opts.focus]);
    shapes.settle();
  } else addTownPhysics(world, land?.field ?? null, builder.colliders, builder.shells);
  world.step();
  // Fire, chimney smoke, sparks and steam; the trees in their pits; the scanned props (braziers, crates, barrels,
  // carts) as instances, as Sindr draws them.
  scene.add(createFires(builder.fires), createSmoke(builder.chimneys, low ? 6 : 10), createEmbers(builder.embers, low ? 6 : 14),
    createSmoke(builder.steam, low ? 4 : 7, STEAM));
  scene.add(createPlants(builder.plants, lib.get('charred_timber_beams'), low));
  const pool = new LightPool(scene, builder.emitters, low ? 2 : 3);
  const props = new Group();
  const placeProps = propKit(renderer, low, lib.get('blackened_rusted_iron'));
  const ready = Promise.all([placeProps(builder.props, props), lib.ready()]).then(() => { scene.add(props); });
  const material = (bucket: Bucket): Material => glows[bucket] ?? lib.get(bucket as Surface);
  const plots = opts.plots ? new FieldPlots({ scene, shapes, material, placeProps, lights: (extra) => pool.setExtra(extra), low }) : null;

  const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType }));
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new ShaderPass(SANITIZE_SHADER));
  composer.addPass(new UnrealBloomPass(new Vector2(640, 360), 0.45, 0.6, 1.05));
  composer.addPass(new ShaderPass(GRADE_SHADER));
  composer.addPass(new OutputPass());
  composer.addPass(low ? new FXAAPass() : new SMAAPass());
  composer.addPass(new SharpenPass());
  const resolution = new ResolutionGovernor((ratio, w, h) => {
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio); composer.setSize(w, h);
  });

  let lateScene: Scene | null = null;
  const warmUp = (object: Object3D, onProgress?: (fraction: number) => void): Promise<void> => {
    if (object === scene) return warm(renderer, scene, camera, scene, composer.renderTarget1, onProgress);
    if (!lateScene) {
      lateScene = new Scene(); lateScene.fog = fog;
      lateScene.environment = scene.environment;
      for (const child of scene.children) if ('isLight' in child) lateScene.add(child.clone());
    }
    const into = lateScene;
    return inTurn(() => warm(renderer, into, camera, object, composer.renderTarget1, onProgress));
  };

  const extras = opts.extras?.({ scene, world, shapes, surface: (name) => lib.get(name), material, low, placeProps, lights: (extra) => pool.setExtra(extra) }) ?? {};

  const focus = new Vector3(opts.focus.x, 0, opts.focus.z);
  let followed: Vector3 | null = null;
  let last = performance.now();
  return {
    scene, camera, renderer, clock,
    physics: { world, shapes, step: () => world.step(), dispose: () => { shapes.dispose(); world.free(); } },
    ready,
    sharpen: () => lib.sharpen((texture) => renderer.initTexture(texture)),
    get posts() { return extras.posts ? [...builder.posts, ...extras.posts()] : builder.posts; },
    browse: builder.browse,
    sounds: {
      market: [...builder.browse, ...builder.posts.filter(post => post.kind === 'keeper')].map(spot => new Vector3(spot.x, spot.y, spot.z)),
      forge: builder.posts.filter(post => post.kind === 'smith').map(post => new Vector3(post.x, post.y, post.z)),
    },
    surfaceAt: (x, y, z) => builder.treads.at(x, y, z) ?? extras.surfaceAt?.(x, y, z) ?? 'worn_flagstones',
    warm: warmUp,
    surface: (name) => lib.get(name),
    ...(extras.hollowGate ? { hollowGate: extras.hollowGate } : {}),
    ...(plots ? { plots } : {}),
    follow(point) { followed = point; },
    groundStep: (controller) => extras.groundStep?.(controller) ?? true,
    setSize(w, h) { resolution.resize(w, h); },
    render() {
      renderer.info.reset();
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      worldTime.value += dt;
      clock.update(dt);
      applyHour();
      rebakeEnv();
      if (followed) focus.copy(followed);
      extras.update?.(dt, focus);
      const texel = (span * 2) / sun.shadow.mapSize.x;
      const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
      sun.target.position.set(fx, 0, fz);
      sun.position.set(fx, 0, fz).addScaledVector(clock.light.direction, 120);
      pool.update(focus, worldTime.value, camera);
      camera.updateMatrixWorld();
      sky.position.copy(camera.position);
      resolution.tick();
      composer.render();
    },
    dispose() {
      extras.dispose?.();
      land?.dispose();
      plots?.dispose();
      pool.dispose();
      composer.dispose();
      lib.dispose();
      envTarget.dispose();
      pmrem.dispose();
      scene.traverse((o) => {
        const m = o as Mesh;
        m.geometry?.dispose();
        const mat = m.material as Material | Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
      });
      renderer.dispose();
    },
  };
}
