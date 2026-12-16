import type { Group, Material, Mesh, Scene } from 'three';
import { seeded, WorldBuilder, type Bucket, type Emitter } from './builder.js';
import { createFires, createSmoke } from './effects.js';
import { drawPlot, plotKey, type PlotView } from './plot-buildings.js';
import type { PlaceProps } from './zone.js';
import { solidsOf } from './shape/solids.js';
import type { ShapeStream } from './shape/stream.js';

/** What the field's plots need from the zone: where to draw, the physics, the town's materials and props. */
export interface FieldPlotsHost {
  scene: Scene;
  /** The zone's shape stream; each plot's solids are a runtime shape in it. */
  shapes: ShapeStream;
  material(bucket: Bucket): Material;
  placeProps: PlaceProps;
  /** The lights of everything raised on the plots, for the zone's light pool. */
  lights(emitters: readonly Emitter[]): void;
  low: boolean;
}

interface Drawn {
  key: string;
  group: Group;
  /** The meshes this plot made itself (not the scanned props, whose geometry the whole field shares). */
  own: Mesh[];
  /** Its fire and smoke, whose materials are its own too. */
  fx: Mesh[];
  emitters: Emitter[];
}

/** A plot's own seed, so it looks the same each time it is drawn and different from its neighbours. */
export function plotSeed(plotId: string): number {
  let h = 2166136261;
  for (const c of plotId) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/**
 * The field's plots as the room tells them: each plot is drawn into a group and a set of solids of its own, and
 * drawn again only when what stands on it changes, so a sale or a new stall on one plot leaves the rest alone.
 */
export class FieldPlots {
  private readonly drawn = new Map<string, Drawn>();
  private disposed = false;

  constructor(private readonly host: FieldPlotsHost) {}

  /** How many plots are drawn, and which keys: for the tests. */
  get keys(): ReadonlyMap<string, string> {
    return new Map([...this.drawn].map(([id, d]) => [id, d.key]));
  }

  /** Applies the room's `land_plots`. Returns the plots that were drawn again. */
  show(plots: readonly PlotView[]): string[] {
    if (this.disposed) return [];
    const changed: string[] = [];
    for (const p of plots) {
      const key = plotKey(p);
      if (this.drawn.get(p.id)?.key === key) continue;
      this.clear(p.id);
      this.drawn.set(p.id, this.draw(p, key));
      changed.push(p.id);
    }
    if (changed.length) this.host.lights([...this.drawn.values()].flatMap((d) => d.emitters));
    return changed;
  }

  private draw(p: PlotView, key: string): Drawn {
    const b = new WorldBuilder({ low: this.host.low });
    drawPlot(b, p, seeded(plotSeed(p.id)));
    const group = b.build((bucket) => this.host.material(bucket));
    group.name = `plot_${p.id}`;
    const own = group.children as Mesh[];
    const made: Mesh[] = [...own];
    const fx: Mesh[] = [];
    if (b.fires.length) fx.push(createFires(b.fires));
    if (b.chimneys.length) fx.push(createSmoke(b.chimneys, this.host.low ? 4 : 7));
    for (const m of fx) group.add(m);
    if (b.props.length) void this.host.placeProps(b.props, group);
    this.host.scene.add(group);
    // A plot's solid blocks; its roofs are drawn only.
    this.host.shapes.add(`plot:${p.id}`, { ...solidsOf(b), shells: [] });
    return { key, group, own: made, fx, emitters: [...b.emitters] };
  }

  private clear(id: string): void {
    const d = this.drawn.get(id);
    if (!d) return;
    this.drawn.delete(id);
    this.host.shapes.remove(`plot:${id}`);
    this.host.scene.remove(d.group);
    // The town's surfaces and props are shared, so only what this plot made is freed.
    for (const m of d.own) m.geometry.dispose();
    for (const m of d.fx) { m.geometry.dispose(); (m.material as Material).dispose(); }
  }

  dispose(): void {
    for (const id of [...this.drawn.keys()]) this.clear(id);
    this.disposed = true;
  }
}
