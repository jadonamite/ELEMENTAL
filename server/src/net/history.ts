/**
 * A short record of where something was, so a hit can be judged against the pose the attacker saw. One record for the
 * whole game now: the fight's own (shared/src/fight-sim/history.ts), which keeps the feet's height for the wall check.
 */
export { PoseHistory, type Pose } from '@elements/shared/fight-sim';
