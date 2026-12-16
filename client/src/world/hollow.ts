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
import { HOLLOW } from '../../../shared/src/economy/world-boss.js';
import { SANITIZE_SHADER, SHADOW_RADIUS, SharpenPass } from '../env/postprocessing.js';
import { installSpecularAA } from '../env/specular-aa.js';
import { createAoMaterial, WorldBuilder, type Bucket } from './builder.js';
import { buildHollow, PIT_GLOW_Y } from './hollow-ground.js';
import { skyUniforms, WorldClock } from './clock.js';
import { createEmbers, createFires, createForgeMaterial, createLavaMaterial, createPaperMaterial, createSmoke, createWaterMaterial, createWetMaterial, createWindowMaterial, LightPool, nightness, STEAM, worldTime } from './effects.js';
import { installHaze } from './haze.js';
import { createSky } from './landscape.js';
import { SurfaceLibrary, type Surface } from './materials.js';
import { addTownPhysics } from './town-physics.js';
import { ShapeStream } from './shape/stream.js';
import { inTurn, warm } from './warmup.js';
import { ResolutionGovernor } from '../env/resolution.js';
import { GRADE_SHADER, propKit, type Zone } from './zone.js';

/** Where a fighter comes down off the causeway into the Hollow, facing the boss. */
export const HOLLOW_SPAWN = { x: HOLLOW.entry.x, z: HOLLOW.entry.z, facing: HOLLOW.entry.facing } as const;

/**
 * The Hollow as a place to fight: the sunken ground built by `buildHollow`, under the same sky and clock as Sindr
 * and Chromara but deep below them, hazed with the pit's heat and lit red from beneath.
 */
export async function createHollow(canvas: HTMLCanvasElement): Promise<Zone> {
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
  const fog = new FogExp2(0x9a7a66, 0.0062);
  scene.fog = fog;
  const camera = new PerspectiveCamera(balance.camera.fov, 1, balance.camera.near, 2400);

  const sky = createSky();
  sky.scale.setScalar(1800);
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
  // Down here the sky is a strip of haze far overhead and the light comes up from the pit: warm shadows, red fog.
  const look = {
    daySky: new Color(0xb0a49a), duskSky: new Color(0xd08a5a), nightSky: new Color(0x6a5a80),
    dayGround: new Color(0x8a3a1c), nightGround: new Color(0x5a1e0c),
    dayFog: new Color(0x9a7a66), duskFog: new Color(0xa8603e), nightFog: new Color(0x2a1410),
  };
  const applyHour = (): void => {
    const night = nightness.value, dusk = skyUniforms.uDusk.value * (1 - night);
    sun.color.copy(clock.light.color);
    sun.intensity = clock.light.intensity * 0.75;
    hemi.color.copy(look.daySky).lerp(look.duskSky, dusk * 0.6).lerp(look.nightSky, night);
    hemi.groundColor.copy(look.dayGround).lerp(look.nightGround, night);
    hemi.intensity = 0.5 - 0.15 * dusk + 0.7 * night;
    fog.color.copy(look.dayFog).lerp(look.duskFog, dusk).lerp(look.nightFog, night);
    scene.environmentIntensity = 0.55 - 0.14 * dusk + 0.1 * night;
    renderer.toneMappingExposure = 1.05 + 0.5 * night;
  };

  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -balance.controller.gravity, z: 0 });
  world.timestep = balance.controller.fixedStep;
  const shapes = new ShapeStream(world);

  const lib = new SurfaceLibrary(renderer, low ? '1k' : '2k');
  const builder = new WorldBuilder({ low });
  buildHollow(builder);
  const glows: Record<string, Material> = {
    window: createWindowMaterial(), forge: createForgeMaterial(), lava: createLavaMaterial(), ao: createAoMaterial(),
    wet: createWetMaterial(), water: createWaterMaterial(), fresh_water: createWaterMaterial('fresh'), paper: createPaperMaterial(),
  };
  const city = builder.build((bucket: Bucket) => glows[bucket] ?? lib.get(bucket as Surface));
  scene.add(city);
  addTownPhysics(world, null, builder.colliders, builder.shells);
  world.step();
  // Fire, chimney smoke, sparks and steam; the trees in their pits; the scanned props (braziers, crates, barrels,
  // carts) as instances, as Sindr draws them.
  scene.add(createFires(builder.fires), createSmoke(builder.chimneys, low ? 6 : 10), createEmbers(builder.embers, low ? 6 : 14),
    createSmoke(builder.steam, low ? 4 : 7, STEAM));
  // Heat off the lava rising out of the pit all round the floor.
  const heat = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2, r = HOLLOW.floor + 12;
    return new Vector3(Math.sin(a) * r, PIT_GLOW_Y + 2, Math.cos(a) * r);
  });
  scene.add(createSmoke(heat, low ? 4 : 8, STEAM));
  const pool = new LightPool(scene, builder.emitters, low ? 2 : 3);
  const props = new Group();
  const placeProps = propKit(renderer, low, lib.get('blackened_rusted_iron'));
  const ready = Promise.all([placeProps(builder.props, props), lib.ready()]).then(() => { scene.add(props); });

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

  const focus = new Vector3(HOLLOW_SPAWN.x, 0, HOLLOW_SPAWN.z);
  let followed: Vector3 | null = null;
  let last = performance.now();
  return {
    scene, camera, renderer, clock,
    physics: { world, shapes, step: () => world.step(), dispose: () => { shapes.dispose(); world.free(); } },
    ready,
    sharpen: () => lib.sharpen((texture) => renderer.initTexture(texture)),
    posts: builder.posts,
    browse: builder.browse,
    sounds: { market: [], forge: [] },
    surfaceAt: (x, y, z) => builder.treads.at(x, y, z) ?? 'ash_cinder_ground',
    surface: (name) => lib.get(name),
    warm: warmUp,
    follow(point) { followed = point; },
    groundStep: () => true,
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
