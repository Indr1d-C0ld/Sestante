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

/** How far the map's outlines lie from the survey's walls, metres: read the survey this much further. `walls`: share of free walls found standing, as the map lies and moved. */
export type MapOffset = { x: number; z: number; walls: [number, number] };

type Outline = { rings: number[][]; area: number; hidden: boolean; isPart: boolean; splitBySurvey?: boolean };

/** Points along the mapped walls that face open ground, with the inward normal, in two halves by building. */
function freeWalls(outlines: Outline[]) {
  const CELL = 20;
  const near = new Map<string, Outline[]>();
  const own = outlines.filter((b) => (!b.hidden || b.splitBySurvey) && !b.isPart && b.area > 40);
  for (const b of own) {
    const xs = b.rings[0]!.filter((_, i) => i % 2 === 0);
    const zs = b.rings[0]!.filter((_, i) => i % 2 === 1);
    const span = (v: number[]) => [Math.floor(v.reduce((p, q) => Math.min(p, q)) / CELL), Math.floor(v.reduce((p, q) => Math.max(p, q)) / CELL)] as const;
    const [i0, i1] = span(xs);
    const [j0, j1] = span(zs);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const list = near.get(`${i}:${j}`);
        if (list) list.push(b);
        else near.set(`${i}:${j}`, [b]);
      }
    }
  }
  const built = (x: number, z: number) => (near.get(`${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`) ?? []).some((b) => insideRings(x, z, b.rings));
  const halves: number[][][] = [[], []];
  for (const [n, b] of own.entries()) {
    const ring = b.rings[0]!;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const dx = ring[j]! - ring[i]!;
      const dz = ring[j + 1]! - ring[i + 1]!;
      const length = Math.hypot(dx, dz);
      if (length < 4) continue;
      for (let s = 2; s < length - 1.5; s += 2) {
        const x = ring[i]! + (dx * s) / length;
        const z = ring[i + 1]! + (dz * s) / length;
        const side = insideRings(x - (dz / length) * 0.8, z + (dx / length) * 0.8, b.rings) ? 1 : -1;
        const nx = (-dz / length) * side;
        const nz = (dx / length) * side;
        if (!insideRings(x + nx * 0.8, z + nz * 0.8, b.rings) || built(x - nx, z - nz) || built(x - nx * 2.5, z - nz * 2.5)) continue;
        halves[n % 2]!.push([x, z, nx, nz]);
      }
    }
  }
  return halves;
}

/**
 * Whether the map as a whole lies beside the survey. Outlines traced over a misplaced photograph all miss their walls the
 * same way, by a metre or more. The offset is the one that puts most free walls on a jump of the survey. It is found twice,
 * on two halves of the buildings, and holds only if they agree and each gains on the other's walls; else null. Offsets
 * under half a metre are left alone: the survey's cells are no finer.
 */
export function mapOffset(s: Survey, outlines: Outline[]): MapOffset | null {
  const halves = freeWalls(outlines);
  if (halves.some((points) => points.length < 200)) return null;
  const standing = (points: number[][], ox: number, oz: number) => {
    let n = 0;
    for (const [x, z, nx, nz] of points as [number, number, number, number][]) {
      const inner = cellUnder(s, x + ox + nx, z + oz + nz);
      const outer = cellUnder(s, x + ox - nx, z + oz - nz);
      if (inner >= 0 && outer >= 0 && riseOf(s, inner) - riseOf(s, outer) > 2.5) n++;
    }
    return n / points.length;
  };
  // A wall is found standing from anywhere within a metre of it: the answer is the middle of the best places, not the first.
  const best = (points: number[][]) => {
    const look = (cx: number, cz: number, reach: number, step: number) => {
      const tried: [number, number, number][] = [];
      const n = Math.round(reach / step);
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) tried.push([standing(points, cx + i * step, cz + j * step), cx + i * step, cz + j * step]);
      const top = tried.reduce((m, row) => Math.max(m, row[0]), 0);
      const good = tried.filter((row) => row[0] >= top - 0.01);
      return { x: good.reduce((s, row) => s + row[1], 0) / good.length, z: good.reduce((s, row) => s + row[2], 0) / good.length };
    };
    const rough = look(0, 0, 3, 0.5);
    return look(rough.x, rough.z, 1.2, 0.2);
  };
  const [a, b] = [best(halves[0]!), best(halves[1]!)];
  if (Math.hypot(a.x - b.x, a.z - b.z) > 0.7) return null;
  const gains = [standing(halves[1]!, a.x, a.z) - standing(halves[1]!, 0, 0), standing(halves[0]!, b.x, b.z) - standing(halves[0]!, 0, 0)];
  if (gains.some((gain) => gain < 0.03)) return null;
  const [x, z] = [(a.x + b.x) / 2, (a.z + b.z) / 2];
  if (Math.hypot(x, z) < 0.5) return null;
  const all = [...halves[0]!, ...halves[1]!];
  return { x, z, walls: [standing(all, 0, 0), standing(all, x, z)] };
}

/** The survey read that much further, under the outlines as the map draws them. */
export const readBeside = (s: Survey, by: MapOffset | null): Survey => (by ? { ...s, x0: s.x0 - by.x, z0: s.z0 - by.z } : s);
