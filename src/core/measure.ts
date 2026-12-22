/** Measures between points of the world (x east, y up, z south, metres) and the numbers of a walking body. */

export type Point3 = { x: number; y: number; z: number };

export type Span = { distance: number; plan: number; rise: number; slope: number; azimuth: number };

/** From a to b: straight and level distance, difference in height, slope in degrees, azimuth from true north. */
export function spanOf(a: Point3, b: Point3): Span {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const rise = b.y - a.y;
  const plan = Math.hypot(dx, dz);
  return {
    distance: Math.hypot(plan, rise),
    plan,
    rise,
    slope: (Math.atan2(rise, plan) * 180) / Math.PI,
    azimuth: ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360,
  };
}

export const metres = (value: number) => (Math.abs(value) >= 1000 ? `${(value / 1000).toFixed(3)} km` : `${value.toFixed(Math.abs(value) < 100 ? 2 : 1)} m`);

/**
 * The walking cycle: one turn of the phase is two steps, left and right. Feet land where the phase crosses a multiple of
 * half a turn. Returns the new phase and how many feet landed on the way.
 */
export function walkCycle(phase: number, moved: number, step: number) {
  const next = phase + (moved / Math.max(0.1, step)) * Math.PI;
  return { phase: next, landed: Math.floor(next / Math.PI) - Math.floor(phase / Math.PI) };
}

/** The shorter way round between two angles, radians. */
export const turnTo = (from: number, to: number) => ((((to - from + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;

/** The point of a closed ring nearest to (x, z), with the outward normal of the side it falls on. Rings are flat [x, z, …]. */
export function nearestOnRing(ring: number[], x: number, z: number) {
  let area = 0;
  let best = { x, z, nx: 0, nz: 1, d: Infinity };
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2]!;
    const az = ring[i * 2 + 1]!;
    const bx = ring[j * 2]!;
    const bz = ring[j * 2 + 1]!;
    area += ax * bz - bx * az;
    const ex = bx - ax;
    const ez = bz - az;
    const len2 = ex * ex + ez * ez;
    if (len2 < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2));
    const px = ax + ex * t;
    const pz = az + ez * t;
    const d = Math.hypot(x - px, z - pz);
    const len = Math.sqrt(len2);
    if (d < best.d) best = { x: px, z: pz, nx: ez / len, nz: -ex / len, d };
  }
  // The side's right-hand normal points out only when the ring turns one way.
  if (area < 0) {
    best.nx = -best.nx;
    best.nz = -best.nz;
  }
  return best;
}
