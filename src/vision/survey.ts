/**
 * An airborne laser survey laid into the world.
 *
 * Survey and map share the real coordinates. A world whose plate leans does not: there the map is carried a few metres
 * along, so that its outlines sit on the roofs as the photograph shows them. The survey has to go along with the map, or
 * every outline reads the street beside its own building. Pure code.
 */
import { distanceToRings, insideRings, type RoofGrid } from "../core/roofs.ts";

/** `x0`, `z0`: where the survey's north-west corner falls in the world. */
export type Survey = { dsm: ArrayLike<number>; ground: ArrayLike<number>; cols: number; rows: number; cellX: number; cellZ: number; x0: number; z0: number };

/** `moved` is how far the world carries the map from its real place (WorldData.frame): zero once plates have a pose. */
export function laySurvey(dsm: ArrayLike<number>, ground: ArrayLike<number>, cols: number, rows: number, halfX: number, halfZ: number, moved: { x: number; z: number } = { x: 0, z: 0 }): Survey {
  return { dsm, ground, cols, rows, cellX: (halfX * 2) / cols, cellZ: (halfZ * 2) / rows, x0: moved.x - halfX, z0: moved.z - halfZ };
}

/** Height above the survey's own ground, by cell. */
export const riseOf = (s: Survey, k: number) => s.dsm[k]! - s.ground[k]!;

export const cellCentre = (s: Survey, k: number) => ({ x: s.x0 + ((k % s.cols) + 0.5) * s.cellX, z: s.z0 + (Math.floor(k / s.cols) + 0.5) * s.cellZ });

/** The cell under a point of the world, or -1 beyond the survey. */
export function cellUnder(s: Survey, x: number, z: number) {
  const i = Math.floor((x - s.x0) / s.cellX);
  const j = Math.floor((z - s.z0) / s.cellZ);
  return i < 0 || j < 0 || i >= s.cols || j >= s.rows ? -1 : j * s.cols + i;
}

function boundsOf(s: Survey, ring: ArrayLike<number>) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]!);
    x1 = Math.max(x1, ring[i]!);
    z0 = Math.min(z0, ring[i + 1]!);
    z1 = Math.max(z1, ring[i + 1]!);
  }
  return { i0: Math.floor((x0 - s.x0) / s.cellX), i1: Math.ceil((x1 - s.x0) / s.cellX), j0: Math.floor((z0 - s.z0) / s.cellZ), j1: Math.ceil((z1 - s.z0) / s.cellZ) };
}

/** Cells whose centre falls inside the outline (first ring) and outside its courtyards (the others). */
export function cellsInside(s: Survey, rings: number[][]) {
  const b = boundsOf(s, rings[0]!);
  const cells: number[] = [];
  for (let j = Math.max(0, b.j0); j < Math.min(s.rows, b.j1); j++) {
    const z = s.z0 + (j + 0.5) * s.cellZ;
    for (let i = Math.max(0, b.i0); i < Math.min(s.cols, b.i1); i++) if (insideRings(s.x0 + (i + 0.5) * s.cellX, z, rings)) cells.push(j * s.cols + i);
  }
  return cells;
}

/** How far from the outline a cell has to be to belong to the building beyond doubt: map and survey disagree by up to 2 m. */
const EDGE = 1.5;

/**
 * Of an outline's cells, those that are surely its own. Along the edge the survey often sees the wall next door: a low
 * house between tall ones took their height. In narrow buildings the inner half is all there is.
 */
export function ownCells(s: Survey, rings: number[][], cells: number[]) {
  const far = cells.map((k) => {
    const { x, z } = cellCentre(s, k);
    return distanceToRings(x, z, rings);
  });
  const reach = Math.min(EDGE, far.reduce((a, b) => Math.max(a, b), 0) / 2);
  return cells.filter((_, i) => far[i]! >= reach);
}

/** The survey around one footprint, as heights above the ground, one cell beyond its bounds, in the world's coordinates. */
export function roofPatch(s: Survey, ring: number[]): RoofGrid {
  const b = boundsOf(s, ring);
  const i0 = Math.max(0, b.i0 - 1);
  const i1 = Math.min(s.cols - 1, b.i1 + 1);
  const j0 = Math.max(0, b.j0 - 1);
  const j1 = Math.min(s.rows - 1, b.j1 + 1);
  const cols = Math.max(0, i1 - i0 + 1);
  const rows = Math.max(0, j1 - j0 + 1);
  const heights = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) heights[j * cols + i] = riseOf(s, (j0 + j) * s.cols + i0 + i);
  }
  // Cells are square enough here: the patch keeps the x spacing.
  return { x0: s.x0 + (i0 + 0.5) * s.cellX, z0: s.z0 + (j0 + 0.5) * s.cellZ, cell: s.cellX, cols, rows, heights };
}
