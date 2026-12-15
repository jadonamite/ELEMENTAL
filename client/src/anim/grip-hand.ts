import { Box3, Quaternion, Vector3, type Object3D } from 'three';

const PALM = 0.08;
const tmp = { s: new Vector3(), e: new Vector3(), w: new Vector3(), t: new Vector3(), a: new Vector3(), b: new Vector3(), n: new Vector3(), palm: new Vector3(), c: new Vector3(), axis: new Vector3() };
const q = new Quaternion(), pq = new Quaternion(), bq = new Quaternion();

/** Turns `bone` by the world-space rotation `delta`, keeping its children's local poses. */
function turnWorld(bone: Object3D, delta: Quaternion): void {
  bone.getWorldQuaternion(bq);
  bone.parent!.getWorldQuaternion(pq);
  bone.quaternion.copy(pq.invert().multiply(delta).multiply(bq));
  bone.updateMatrixWorld(true);
}

/**
 * Where along a weapon a second hand may hold it, in metres from the Grip along Grip→Tip (negative toward the pommel):
 * the whole shaft of a staff, only the handle below the right hand of a blade.
 */
export function shaftRange(holder: Object3D, base: Vector3, tip: Vector3, staff: boolean): [number, number] {
  holder.updateWorldMatrix(true, true);
  const box = new Box3().setFromObject(holder);
  const inv = holder.matrixWorld.clone().invert();
  const axis = tip.clone().sub(base).normalize();
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 8; i++) {
    const c = new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv);
    const s = c.sub(base).dot(axis);
    lo = Math.min(lo, s); hi = Math.max(hi, s);
  }
  return staff ? [lo + 0.06, hi - 0.06] : [Math.min(lo + 0.03, -0.1), -0.1];
}

/**
 * Two-handed blows: wherever the clip brings the free (left) hand to the weapon, the arm is bent so the palm closes on the
 * shaft instead of hanging beside it. The clip keeps the hand when it is away from the weapon (a one-handed beat).
 */
export class GripHand {
  private constructor(private readonly upper: Object3D, private readonly lower: Object3D, readonly hand: Object3D) {}

  static for(root: Object3D): GripHand | null {
    const upper = root.getObjectByName('upperarm_l'), lower = root.getObjectByName('lowerarm_l'), hand = root.getObjectByName('hand_l');
    return upper && lower && hand ? new GripHand(upper, lower, hand) : null;
  }

  /**
   * `base`/`tip` are the weapon's Grip and Tip in world space, `range` the holdable stretch of it (shaftRange).
   * Returns how strongly the hand was put on the shaft, 0 to 1.
   */
  apply(base: Vector3, tip: Vector3, range: readonly [number, number]): number {
    const { s, e, w, t, a, b, n, palm, c, axis } = tmp;
    this.upper.getWorldPosition(s); this.lower.getWorldPosition(e); this.hand.getWorldPosition(w);
    // The palm sits a little past the wrist, along the forearm.
    palm.copy(w).sub(e).normalize().multiplyScalar(PALM).add(w);
    axis.copy(tip).sub(base);
    const length = axis.length();
    if (length < 1e-4) return 0;
    axis.divideScalar(length);
    let along = palm.clone().sub(base).dot(axis);
    along = Math.min(range[1], Math.max(range[0], along));
    // Never on top of the right hand: slide to the nearer side of it.
    if (Math.abs(along) < 0.1) along = range[0] < -0.1 && (along < 0 || range[1] < 0.1) ? -0.1 : 0.1;
    c.copy(base).addScaledVector(axis, along);
    const gap = c.distanceTo(palm);
    // Held when the clip brings the hand within reach of the shaft; left alone when it swings free.
    const weight = gap < 0.14 ? 1 : gap > 0.32 ? 0 : 1 - (gap - 0.14) / 0.18;
    if (weight <= 0) return 0;
    t.copy(w).addScaledVector(c.sub(palm), weight);
    const upperLen = s.distanceTo(e), lowerLen = e.distanceTo(w);
    const reach = Math.min(upperLen + lowerLen - 1e-3, Math.max(Math.abs(upperLen - lowerLen) + 1e-3, s.distanceTo(t)));
    // Bend the elbow so shoulder to wrist spans `reach`, in the arm's own bending plane.
    a.copy(s).sub(e).normalize(); b.copy(w).sub(e).normalize();
    n.crossVectors(a, b);
    if (n.lengthSq() < 1e-8) n.set(1, 0, 0); else n.normalize();
    const now = Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
    const want = Math.acos(Math.min(1, Math.max(-1, (upperLen * upperLen + lowerLen * lowerLen - reach * reach) / (2 * upperLen * lowerLen))));
    turnWorld(this.lower, q.setFromAxisAngle(n, want - now));
    // Then swing the whole arm from the shoulder so the wrist lands on its mark.
    this.hand.getWorldPosition(w);
    turnWorld(this.upper, q.setFromUnitVectors(a.copy(w).sub(s).normalize(), b.copy(t).sub(s).normalize()));
    return weight;
  }
}
