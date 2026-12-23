/**
 * The lean of a satellite plate: a satellite rarely looks straight down, so whatever stands at height z appears shifted
 * by z times a fixed vector, away from the satellite. Aerial orthophotos are corrected and show almost none; WorldView
 * mosaics showed 10 degrees (Paris) and 16 degrees (London). Pure code.
 *
 * Estimated from an airborne survey: every step in the surveyed surface, projected with a candidate lean, should land on
 * an edge of the plate. Without a survey the roofs' own edges were tried and were not reliable (a lean and a map shift
 * look alike when buildings are of similar height), so elsewhere the lean is set by hand.
 */

export type Lean = {
  /** Plate shift per metre of height, east and south (the world's x and z). */
  x: number;
  z: number;
  /** Shift of the ground itself between map and plate, in metres. */
  shiftX: number;
  shiftZ: number;
  /** How much better the edges line up than with no lean at all: 1 is no better. */
  gain: number;
  /** Survey edges the estimate rests on. */
  edges: number;
  /** Metres between the ground shifts found on two halves of the box; null when one of them has too few edges. */
  split: number | null;
};

export type LeanSurface = { heights: ArrayLike<number>; cols: number; rows: number; cell: number };

/** Edge strength of a luminance raster, capped so that a few hard edges cannot outvote the rest. */
export function edgeMap(lum: ArrayLike<number>, cols: number, rows: number) {
  const out = new Float32Array(cols * rows);
  for (let j = 1; j < rows - 1; j++) {
    for (let i = 1; i < cols - 1; i++) {
      const k = j * cols + i;
      out[k] = Math.min(0.4, Math.hypot(lum[k + 1]! - lum[k - 1]!, lum[k + cols]! - lum[k - cols]!));
    }
  }
  return out;
}

/** Ground shifts beyond this, and leans beyond `maxLean`, are not looked for: metres. */
const FAR = 6;

/**
 * Lean and ground shift from a survey. `lum` is the plate's luminance resampled on the survey's grid; `heights` the
 * surface above the ground. The two are searched together: with the ground held still a plate that is off the map passes
 * for one that leans. The same search on two halves of the box, in a chequerboard, says how far the answer can be trusted.
 */
export function leanFromSurface(lum: ArrayLike<number>, surface: LeanSurface, maxLean = 0.6): Lean | null {
  const { heights, cols, rows, cell } = surface;
  const plate = edgeMap(lum, cols, rows);
  // Steps of more than two metres on something taller than three: building and tree outlines, at the height of the top.
  const all: number[] = [];
  for (let j = 1; j < rows - 1; j++) {
    for (let i = 1; i < cols - 1; i++) {
      const k = j * cols + i;
      const z = heights[k]!;
      if (!(z > 3)) continue;
      const step = Math.max(Math.abs(heights[k + 1]! - heights[k - 1]!), Math.abs(heights[k + cols]! - heights[k - cols]!));
      if (step > 2) all.push(i, j, z / cell);
    }
  }
  if (all.length / 3 < 500) return null;
  const thin = (from: number[], most: number) => {
    const every = Math.max(1, Math.floor(from.length / 3 / most));
    const out: number[] = [];
    for (let n = 0; n < from.length / 3; n += every) out.push(from[n * 3]!, from[n * 3 + 1]!, from[n * 3 + 2]!);
    return Float32Array.from(out);
  };
  const score = (pts: Float32Array, sx: number, sy: number, lx: number, ly: number) => {
    let s = 0;
    for (let n = 0; n < pts.length; n += 3) {
      const x = (pts[n]! + sx + lx * pts[n + 2]! + 0.5) | 0;
      const y = (pts[n + 1]! + sy + ly * pts[n + 2]! + 0.5) | 0;
      if (x > 0 && y > 0 && x < cols - 1 && y < rows - 1) s += plate[y * cols + x]!;
    }
    return s / (pts.length / 3);
  };
  type Try = [value: number, sx: number, sy: number, lx: number, ly: number];
  const search = (from: number[]): Try => {
    const few = thin(from, 1800);
    const many = thin(from, 8000);
    // Whole cells here, so that one projection serves every shift; points that some shift would push off the edge sit out.
    const far = Math.round(FAR / cell);
    const pace = Math.max(1, Math.round(2 / cell));
    const shifts: number[] = [];
    for (let s = -far; s <= far; s += pace) shifts.push(s);
    const tries: Try[] = [];
    const at = new Int32Array(few.length / 3);
    for (let lx = -maxLean; lx <= maxLean + 1e-9; lx += 0.04) {
      for (let ly = -maxLean; ly <= maxLean + 1e-9; ly += 0.04) {
        let count = 0;
        for (let n = 0; n < few.length; n += 3) {
          const x = (few[n]! + lx * few[n + 2]! + 0.5) | 0;
          const y = (few[n + 1]! + ly * few[n + 2]! + 0.5) | 0;
          if (x > far && y > far && x < cols - 1 - far && y < rows - 1 - far) at[count++] = y * cols + x;
        }
        if (!count) continue;
        for (const sx of shifts) {
          for (const sy of shifts) {
            const move = sy * cols + sx;
            let s = 0;
            for (let n = 0; n < count; n++) s += plate[at[n]! + move]!;
            tries.push([s / (few.length / 3), sx, sy, lx, ly]);
          }
        }
      }
    }
    tries.sort((p, q) => q[0] - p[0]);
    let best: Try = [-1, 0, 0, 0, 0];
    for (const start of tries.slice(0, 6)) {
      let at: Try = [score(many, start[1], start[2], start[3], start[4]), start[1], start[2], start[3], start[4]];
      for (const [ds, dl] of [[1, 0.02], [0.5, 0.01]] as const) {
        for (let round = 0; round < 5; round++) {
          const from = at;
          for (let n = 0; n < 81; n++) {
            const next = [from[1] + ((n % 3) - 1) * ds, from[2] + ((Math.floor(n / 3) % 3) - 1) * ds, from[3] + ((Math.floor(n / 9) % 3) - 1) * dl, from[4] + (Math.floor(n / 27) - 1) * dl] as const;
            const v = score(many, ...next);
            if (v > at[0]) at = [v, ...next];
          }
          if (at === from) break;
        }
      }
      if (at[0] > best[0]) best = at;
    }
    return best;
  };
  const [v, sx, sy, lx, ly] = search(all);
  const side = 100 / cell;
  const half = (which: number) => {
    const out: number[] = [];
    for (let n = 0; n < all.length; n += 3) if ((Math.floor(all[n]! / side) + Math.floor(all[n + 1]! / side)) % 2 === which) out.push(all[n]!, all[n + 1]!, all[n + 2]!);
    return out;
  };
  const parts = [half(0), half(1)];
  const both = parts.every((part) => part.length >= 900) ? parts.map(search) : null;
  const none = score(thin(all, 8000), 0, 0, 0, 0);
  return {
    x: lx,
    z: ly,
    shiftX: sx * cell,
    shiftZ: sy * cell,
    gain: none > 0 ? v / none : 1,
    edges: all.length / 3,
    split: both ? Math.hypot(both[0]![1] - both[1]![1], both[0]![2] - both[1]![2]) * cell : null,
  };
}

/** Whether a survey's answer is firm enough to move the ground by it: both halves of the box say the same within 2 m, and the edges do line up. */
export const firmLean = (lean: Lean) => lean.split != null && lean.split <= 2 && lean.gain >= 1.05;

/**
 * Height of the roof the map was laid on. Without a pose the map is moved until the outlines with most corners fall on
 * the plate's roofs: a lean must count from that height, or those roofs, already in place, would be moved twice.
 */
export function usualRoof(buildings: { rings: number[][]; height: number; roofHeight: number; isPart: boolean }[]) {
  const big = buildings.filter((b) => !b.isPart).sort((a, b) => b.rings[0]!.length - a.rings[0]!.length).slice(0, 320);
  const tall = big.map((b) => b.height - b.roofHeight / 2).sort((a, b) => a - b);
  return tall[tall.length >> 1] ?? 0;
}

/** Lean as a photographer would say it: tilt from the vertical and the direction the tops fall towards, in degrees. */
export function describeLean(lean: { x: number; z: number }) {
  const tilt = (Math.atan(Math.hypot(lean.x, lean.z)) * 180) / Math.PI;
  const toward = ((Math.atan2(lean.x, -lean.z) * 180) / Math.PI + 360) % 360;
  return { tilt, toward };
}

/** Inverse of describeLean. */
export function leanFrom(tiltDeg: number, towardDeg: number) {
  const t = Math.tan((tiltDeg * Math.PI) / 180);
  const a = (towardDeg * Math.PI) / 180;
  return { x: t * Math.sin(a), z: -t * Math.cos(a) };
}
