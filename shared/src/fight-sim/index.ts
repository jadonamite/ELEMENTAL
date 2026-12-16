/**
 * One fight simulation for robbers, run by the server and drawn by the browser. See docs/FIGHT-SIM.md for what it
 * keeps from the browser's robber, where the timing table and walk map plug in, and what it does not cover yet.
 * Reached as `@elements/shared/fight-sim`, so the main rules never load the physics.
 */
export * from './vec.js';
export * from './mover.js';
export * from './space.js';
export * from './timings.js';
export * from './routes.js';
export * from './history.js';
export * from './reactions.js';
export * from './afflictions.js';
export * from './robber.js';
export * from './judge.js';
export * from './fight.js';
