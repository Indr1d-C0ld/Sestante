/**
 * A plate sewn from several photographs: each shows its own piece of ground, taken by its own satellite on its own day,
 * and leans its own way. The first photograph is the plate's own; the others say where they lie. Coordinates are the
 * reader's: metres on the world or cells of a grid, x east and y south, as long as the lean is in the same unit.
 */
export type Piece = {
  /** Where the plate shows this photograph; flat rings, even-odd. Left out for the first one, which has whatever is left. */
  rings?: number[][];
  /** Shift of what stands, per metre of height. */
  x: number;
  y: number;
};

/** Even-odd test over all the rings together, so that holes and islands come out right. */
export function within(rings: number[][], x: number, y: number) {
  let odd = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [ax, ay, bx, by] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
  }
  return odd;
}

/** The photograph that shows a point of the plate. */
export function pieceAt(pieces: Piece[], x: number, y: number) {
  for (let i = 1; i < pieces.length; i++) if (within(pieces[i]!.rings!, x, y)) return i;
  return 0;
}

/**
 * The photograph that shows the top of what stands h metres over (x, y). Each lays it elsewhere on the plate: the one
 * that holds the place where it would lay it. Along the seam none may, or two: then it is the one that shows the ground.
 */
export function pieceSeeing(pieces: Piece[], x: number, y: number, h: number) {
  if (pieces.length < 2) return 0;
  const ground = pieceAt(pieces, x, y);
  const shows = (i: number) => pieceAt(pieces, x + pieces[i]!.x * h, y + pieces[i]!.y * h) === i;
  if (shows(ground)) return ground;
  const other = pieces.findIndex((_, i) => i !== ground && shows(i));
  return other >= 0 ? other : ground;
}

/** A ring cut to a rectangle, edge by edge. Pieces that touch the border twice stay joined along it, which filling does not mind. */
export function clipRing(ring: number[], west: number, north: number, east: number, south: number) {
  let pts = ring;
  for (const [axis, limit, keep] of [[0, west, 1], [0, east, -1], [1, north, 1], [1, south, -1]] as const) {
    const out: number[] = [];
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const a = (pts[j + axis]! - limit) * keep;
      const b = (pts[i + axis]! - limit) * keep;
      if (a >= 0 !== b >= 0) {
        const t = a / (a - b);
        out.push(pts[j]! + (pts[i]! - pts[j]!) * t, pts[j + 1]! + (pts[i + 1]! - pts[j + 1]!) * t);
      }
      if (b >= 0) out.push(pts[i]!, pts[i + 1]!);
    }
    pts = out;
    if (!pts.length) break;
  }
  return pts;
}
