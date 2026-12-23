import { pieceAt, within } from "./parts.ts";
import { piecesOf, type Expedition, type PlatePose } from "./types.ts";

type Shift = (x: number, z: number) => { x: number; z: number };

/**
 * How far a spot of the photograph moves in the world when the plate goes from one pose to another. On a plate sewn from
 * several photographs each spot goes with its own.
 */
export function plateShift(was: PlatePose | null, now: PlatePose | null): Shift {
  const pieces = was?.parts ? piecesOf(was) : [];
  return (x, z) => {
    const i = pieceAt(pieces, x, z);
    const before = i ? was!.parts![i - 1]! : was;
    const [px, pz] = [x + (before?.x ?? 0), z + (before?.z ?? 0)];
    const after = now?.parts?.find((part) => within(part.rings, px, pz)) ?? now;
    return { x: px - (after?.x ?? 0) - x, z: pz - (after?.z ?? 0) - z };
  };
}

/**
 * Carries everything the user left in the world along with the plate, when the plate is read shifted from where it was: a
 * stake driven into a corner of the photograph stays in that corner. Notes keep the latitude and
 * longitude they were written with, and the chosen point is a coordinate, not a mark on the photograph: neither moves.
 */
export function moveMarks(e: Expedition, shift: Shift): Expedition {
  const at = <T extends { x: number; z: number }>(row: T): T => {
    const by = shift(row.x, row.z);
    return { ...row, x: row.x + by.x, z: row.z + by.z };
  };
  const flat = (pts: number[]) => {
    const out: number[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const by = shift(pts[i]!, pts[i + 1]!);
      out.push(pts[i]! + by.x, pts[i + 1]! + by.z);
    }
    return out;
  };
  // What is one body goes whole, with the photograph under its middle.
  const whole = (ring: number[]) => {
    let [x, z] = [0, 0];
    for (let i = 0; i < ring.length; i += 2) {
      x += (2 * ring[i]!) / ring.length;
      z += (2 * ring[i + 1]!) / ring.length;
    }
    const by = shift(x, z);
    return ring.map((v, i) => v + (i % 2 ? by.z : by.x));
  };
  return {
    ...e,
    pins: e.pins.map((pin) => (pin.id === "punto" ? pin : at(pin))),
    sheet: { strokes: e.sheet.strokes.map((row) => ({ ...row, pts: flat(row.pts) })), labels: e.sheet.labels.map(at) },
    track: flat(e.track),
    hypotheses: e.hypotheses?.map((row) => ({ ...row, ring: whole(row.ring) })),
    overlays: e.overlays?.map((row) => {
      const [a, b, c, d, f, g] = row.transform;
      const middle = (of: (p: { x: number; z: number }) => number) => row.points.reduce((s, p) => s + of(p), 0) / Math.max(1, row.points.length);
      const by = shift(middle((p) => p.x), middle((p) => p.z));
      return { ...row, points: row.points.map((p) => ({ ...p, x: p.x + by.x, z: p.z + by.z })), transform: [a, b, c + by.x, d, f, g + by.z] };
    }),
    placement: e.placement && at(e.placement),
    stereo: e.stereo && { ...e.stereo, window: at(e.stereo.window) },
    masses: e.masses?.map((row) => ({ ...row, ring: whole(row.ring) })),
    studies: e.studies?.map(at),
    figures: e.figures?.map(at),
    investigation: e.investigation && { ...e.investigation, candidates: e.investigation.candidates.map((row) => ({ ...at(row), clues: row.clues.map(at) })) },
    routes: e.routes?.map((row) => ({ ...row, points: row.points.map(at) })),
  };
}
