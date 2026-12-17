/**
 * What the game server takes from the world's shape: the stream and the Sindr scene's sources. The server bundles
 * this file (server/scripts/bundle-world-shape.mjs); nothing here may touch a page, a canvas or a worker.
 */
export { ShapeStream, type ShapePiece, type ShapeSource, type ShapeStreamOptions } from './stream.js';
export { sindrShapeSources, sindrWaterAt, SINDR_FRAME, type SindrShapeOptions } from './sindr.js';
export type { Solids, Frame } from './solids.js';
export { homeTownShapeSources, homeWaterAt, HOME_FRAME } from './home-town.js';
export { hollowShapeSources, HOLLOW_FRAME } from './hollow.js';
export { isSceneName, SCENE_NAMES, worldScene, type CellRange, type SceneName, type WorldScene } from './scenes.js';
