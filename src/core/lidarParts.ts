/**
 * A footprint split into the parts an airborne survey sees at different heights: wings, low annexes, courtyards. A map
 * outline holding a six-storey front and a one-storey back shop is one building to the map and two to the laser. Pure code.
 *
 * Neighbouring cells belong to the same part when the surface changes little between them, as it does along a roof's
 * slope, and to different parts where it jumps, as it does at a wall. Ground-level parts are courtyards and stay empty.
 */
import { distanceToRings, insideRings } from "./roofs.ts";

/** Parts the laser survey split out of a building carry its id followed by this; colour and presence follow the building. */
export const SURVEY_PART = ":rilievo";
export const familyId = (id: string) => id.split(SURVEY_PART)[0]!;

export type PartGrid = {
  /** Heights above the ground, NaN where the survey has nothing. */
  heights: Float32Array;
  /** 1 where the cell's centre is inside the footprint. */
  inside: Uint8Array;
  /** 1 where the cell is far enough from the outline to be this building and not the wall next door. */
  own?: Uint8Array;
  /** Towers and spires (towerCells), numbered from 1: each a part of its own, however steep its sides. */
  towers?: Uint8Array;
  /** The footprint as the map draws it: where parts reach it they follow its lines, not the survey's cells. */
  outline?: number[][];
  cols: number;
  rows: number;
  /** World position of the first cell's corner (not centre), and the cell size. */
  x0: number;
  z0: number;
  cell: number;
};

export type SurveyedPart = { rings: number[][]; height: number; median: number; cells: number; tower?: { eave: number; top: number } };

/**
 * Towers and spires over a church: cells well above most of its roof, close together, at least `minArea` square metres and
 * no more than a third of the plan. Down a spire the surface drops several metres from a cell to the next, which
 * anywhere else is a wall: read as roofs they came apart and were lost in the nave.
 */
export function towerCells(grid: PartGrid, minArea = 9) {
  const { heights, inside, cols, rows } = grid;
  const out = new Uint8Array(cols * rows);
  const standing: number[] = [];
  for (let k = 0; k < heights.length; k++) if (inside[k] && heights[k]! > OPEN) standing.push(heights[k]!);
  if (standing.length < 25) return { towers: out, count: 0 };
  standing.sort((a, b) => a - b);
  const body = standing[Math.floor(standing.length * 0.75)]!;
  const over = Math.max(body * 1.25, body + 6);
  const high = (k: number) => inside[k] === 1 && heights[k]! > over;
  const seen = new Uint8Array(cols * rows);
  let count = 0;
  for (let start = 0; start < heights.length; start++) {
    if (seen[start] || !high(start)) continue;
    const cells = [start];
    seen[start] = 1;
    for (let at = 0; at < cells.length; at++) {
      const k = cells[at]!;
      const i = k % cols;
      for (const n of [i < cols - 1 ? k + 1 : -1, i > 0 ? k - 1 : -1, k + cols < heights.length ? k + cols : -1, k - cols]) {
        if (n < 0 || seen[n] || !high(n)) continue;
        seen[n] = 1;
        cells.push(n);
      }
    }
    if (cells.length * grid.cell * grid.cell < minArea || cells.length > standing.length / 3 || count >= 250) continue;
    count++;
    for (const k of cells) out[k] = count;
  }
  return { towers: out, count };
}

/** Steps between neighbouring cells larger than this are walls; smaller ones are roof slopes. */
const STEP = 1.6;
/** Parts lower than this are courtyards, yards or passages: left open. */
const OPEN = 2.5;

/** Where a tower's walls end and its roof begins, among its cells from the lowest: the first are the wall's own edge. */
const TOWER_EAVE = 0.3;

/** The least share of a part's cells that must be the building's own: along an outline, a strip two metres wide. */
const OWN_SHARE = 0.25;

/**
 * Connected parts of the footprint by height continuity. Parts smaller than `minCells` join the neighbour they share most
 * edge with: one tall cell of a chimney or a lamp is not a wing. So do parts made of the footprint's very edge (`own`): a
 * strip a metre wide along the outline is the neighbour's wall, seen because map and survey disagree by about as much.
 */
export function segmentParts(grid: PartGrid, minCells = 12) {
  const { heights, inside, own, towers, cols, rows } = grid;
  const label = new Int32Array(cols * rows).fill(-1);
  const members: number[][] = [];
  const near = (k: number) => {
    const i = k % cols;
    return [i < cols - 1 ? k + 1 : -1, i > 0 ? k - 1 : -1, k + cols < cols * rows ? k + cols : -1, k - cols];
  };
  for (let start = 0; start < cols * rows; start++) {
    if (!inside[start] || label[start]! >= 0 || !Number.isFinite(heights[start]!)) continue;
    const cells = [start];
    label[start] = members.length;
    for (let at = 0; at < cells.length; at++) {
      const k = cells[at]!;
      for (const n of near(k)) {
        if (n < 0 || !inside[n] || label[n]! >= 0 || !Number.isFinite(heights[n]!)) continue;
        if ((towers?.[n] ?? 0) !== (towers?.[k] ?? 0)) continue;
        if (!towers?.[k] && Math.abs(heights[n]! - heights[k]!) > STEP) continue;
        label[n] = members.length;
        cells.push(n);
      }
    }
    members.push(cells);
  }
  const mine = members.map((cells) => (own ? cells.reduce((s, k) => s + own[k]!, 0) : cells.length));
  // Small parts join their most connected neighbour, until none is left.
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const [p, cells] of members.entries()) {
      if (!cells.length || towers?.[cells[0]!] || (cells.length >= minCells && mine[p]! >= cells.length * OWN_SHARE)) continue;
      const touch = new Map<number, number>();
      for (const k of cells) {
        for (const n of near(k)) {
          const q = n < 0 ? -1 : label[n]!;
          if (q >= 0 && q !== p) touch.set(q, (touch.get(q) ?? 0) + 1);
        }
      }
      let best = -1;
      let most = 0;
      for (const [q, c] of touch) if (c > most) [best, most] = [q, c];
      if (best < 0) continue;
      for (const k of cells) {
        label[k] = best;
        members[best]!.push(k);
      }
      mine[best]! += mine[p]!;
      members[p] = [];
      moved = true;
    }
    if (!moved) break;
  }
  return { label, members };
}

/**
 * Outlines of the cells where `mask` is set, as closed rings in world coordinates: outer rings counter-clockwise (in
 * x,z with z south), holes the other way. Built from the cell edges between inside and outside, chained into loops.
 */
export function traceRings(mask: Uint8Array, cols: number, rows: number, x0: number, z0: number, cell: number) {
  // Directed edges with the inside on the left, as corner index pairs on a (cols+1) x (rows+1) lattice.
  const W = cols + 1;
  const next = new Map<number, number[]>();
  const add = (a: number, b: number) => {
    const list = next.get(a);
    if (list) list.push(b);
    else next.set(a, [b]);
  };
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < cols && j < rows && mask[j * cols + i] === 1;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (!on(i, j)) continue;
      const tl = j * W + i;
      const tr = tl + 1;
      const bl = tl + W;
      const br = bl + 1;
      if (!on(i, j - 1)) add(tr, tl);
      if (!on(i, j + 1)) add(bl, br);
      if (!on(i - 1, j)) add(tl, bl);
      if (!on(i + 1, j)) add(br, tr);
    }
  }
  const rings: number[][] = [];
  while (next.size) {
    const [start] = next.keys();
    const loop: number[] = [start!];
    let at = start!;
    for (let guard = 0; guard < 1e6; guard++) {
      const list = next.get(at);
      if (!list?.length) break;
      const to = list.pop()!;
      if (!list.length) next.delete(at);
      if (to === start) break;
      loop.push(to);
      at = to;
    }
    if (loop.length < 4) continue;
    const ring: number[] = [];
    for (const c of loop) ring.push(x0 + (c % W) * cell, z0 + Math.floor(c / W) * cell);
    rings.push(ring);
  }
  return rings;
}

/** Douglas-Peucker on a closed ring, keeping its two farthest-apart points fixed. `weight` makes a point count for more. */
export function simplifyRing(ring: number[], tolerance: number, weight?: ArrayLike<number>) {
  const n = ring.length / 2;
  if (n <= 4) return ring;
  const a = 0;
  let b = 0;
  let far = -1;
  for (let i = 0; i < n; i++) {
    const d = (ring[i * 2]! - ring[0]!) ** 2 + (ring[i * 2 + 1]! - ring[1]!) ** 2;
    if (d > far) [far, b] = [d, i];
  }
  const keep = new Uint8Array(n);
  keep[a] = keep[b] = 1;
  const run = (from: number, to: number) => {
    const span = (to - from + n) % n;
    if (span < 2) return;
    const ax = ring[from * 2]!;
    const az = ring[from * 2 + 1]!;
    const bx = ring[to * 2]!;
    const bz = ring[to * 2 + 1]!;
    const len = Math.hypot(bx - ax, bz - az) || 1;
    let worst = -1;
    let at = -1;
    for (let s = 1; s < span; s++) {
      const k = (from + s) % n;
      const d = Math.abs((bx - ax) * (az - ring[k * 2 + 1]!) - (ax - ring[k * 2]!) * (bz - az)) / len * (weight?.[k] ?? 1);
      if (d > worst) [worst, at] = [d, k];
    }
    if (worst > tolerance) {
      keep[at] = 1;
      run(from, at);
      run(at, to);
    }
  };
  run(a, b);
  run(b, a);
  const kept: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) kept.push(ring[i * 2]!, ring[i * 2 + 1]!);
  // The fixed starting point may sit in the middle of a straight side: drop points that make no turn.
  const m = kept.length / 2;
  const out: number[] = [];
  for (let i = 0; i < m; i++) {
    const p = (i + m - 1) % m;
    const q = (i + 1) % m;
    const cross = (kept[i * 2]! - kept[p * 2]!) * (kept[q * 2 + 1]! - kept[i * 2 + 1]!) - (kept[i * 2 + 1]! - kept[p * 2 + 1]!) * (kept[q * 2]! - kept[i * 2]!);
    if (Math.abs(cross) > 1e-9) out.push(kept[i * 2]!, kept[i * 2 + 1]!);
  }
  return out.length >= 6 ? out : ring;
}

const signedArea = (ring: number[]) => {
  let s = 0;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) s += ring[j * 2]! * ring[i * 2 + 1]! - ring[i * 2]! * ring[j * 2 + 1]!;
  return s / 2;
};

/** Parts are traced along the map's outline on cells about this wide, metres. */
const FINE = 0.25;

/**
 * The survey's labels on cells `finer` times smaller, cut on the map's outline: the footprint's edge takes the label of
 * the nearest cell inside it.
 */
function refine(grid: PartGrid, label: Int32Array, outline: number[][], finer: number) {
  const { cols, rows } = grid;
  const fine = new Int32Array(cols * rows * finer * finer).fill(-1);
  const step = grid.cell / finer;
  // Cells with all their neighbours inside are whole: only the others meet the outline.
  const whole = new Uint8Array(cols * rows);
  for (let j = 1; j < rows - 1; j++) {
    for (let i = 1; i < cols - 1; i++) {
      let all = 1;
      for (let n = -1; n <= 1 && all; n++) for (let m = -1; m <= 1 && all; m++) all = label[(j + n) * cols + i + m]! < 0 ? 0 : 1;
      whole[j * cols + i] = all;
    }
  }
  for (let j = 0; j < rows * finer; j++) {
    const z = grid.z0 + (j + 0.5) * step;
    const cj = Math.floor(j / finer);
    for (let i = 0; i < cols * finer; i++) {
      const x = grid.x0 + (i + 0.5) * step;
      const ci = Math.floor(i / finer);
      let best = label[cj * cols + ci]!;
      if (whole[cj * cols + ci]) {
        fine[j * cols * finer + i] = best;
        continue;
      }
      if (!insideRings(x, z, outline)) continue;
      for (let reach = 1, near = Infinity; best < 0 && reach <= 2; reach++) {
        for (let nj = Math.max(0, cj - reach); nj <= Math.min(rows - 1, cj + reach); nj++) {
          for (let ni = Math.max(0, ci - reach); ni <= Math.min(cols - 1, ci + reach); ni++) {
            if (label[nj * cols + ni]! < 0) continue;
            const d = (ni + 0.5 - (i + 0.5) / finer) ** 2 + (nj + 0.5 - (j + 0.5) / finer) ** 2;
            if (d < near) [near, best] = [d, label[nj * cols + ni]!];
          }
        }
      }
      fine[j * cols * finer + i] = best;
    }
  }
  return fine;
}

/** A traced ring simplified; along the map's outline it lies on it, corners included. */
function followOutline(ring: number[], tolerance: number, outline: number[][]) {
  const along = (x: number, z: number) => distanceToRings(x, z, outline) < 0.4;
  const kept = simplifyRing(ring, tolerance, Float32Array.from({ length: ring.length / 2 }, (_, i) => (along(ring[i * 2]!, ring[i * 2 + 1]!) ? 3 : 1)));
  const out: number[] = [];
  for (let i = 0; i < kept.length; i += 2) {
    let [x, z] = [kept[i]!, kept[i + 1]!];
    if (along(x, z)) [x, z] = ontoRings(x, z, outline, 0.6);
    const n = out.length;
    if (n && Math.hypot(out[n - 2]! - x, out[n - 1]! - z) < 0.05) continue;
    out.push(x, z);
  }
  if (out.length > 2 && Math.hypot(out[0]! - out[out.length - 2]!, out[1]! - out[out.length - 1]!) < 0.05) out.length -= 2;
  return out.length >= 6 ? out : kept;
}

/** The nearest corner of the rings if one is within `corner`, else the nearest point of their sides. */
function ontoRings(x: number, z: number, rings: number[][], corner: number): [number, number] {
  let best: [number, number] = [x, z];
  let near = corner;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const d = Math.hypot(ring[i]! - x, ring[i + 1]! - z);
      if (d < near) [near, best] = [d, [ring[i]!, ring[i + 1]!]];
    }
  }
  if (near < corner) return best;
  near = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [ax, az, dx, dz] = [ring[j]!, ring[j + 1]!, ring[i]! - ring[j]!, ring[i + 1]! - ring[j + 1]!];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d < near) [near, best] = [d, [ax + dx * t, az + dz * t]];
    }
  }
  return best;
}

/**
 * The parts of one footprint: each with its outline (outer ring first, then holes), its 95th-percentile height and its
 * median, ready to stand as a building of its own. Courtyards and anything lower than 2.5 m are left out: `open` is how
 * many square metres of them are surely the building's own.
 */
export function surveyedParts(grid: PartGrid, tolerance = 0.8, minArea = 12): { parts: SurveyedPart[]; open: number } {
  const area = grid.cell * grid.cell;
  const { label, members } = segmentParts(grid, Math.ceil(minArea / area));
  const { outline } = grid;
  const parts: SurveyedPart[] = [];
  let open = 0;
  const finer = outline ? Math.max(1, Math.round(grid.cell / FINE)) : 1;
  const cell = grid.cell / finer;
  let fine: Int32Array | null = outline ? null : label;
  for (const [p, all] of members.entries()) {
    if (!all.length) continue;
    // Its heights from its own cells, where there are enough of them.
    const deep = grid.own ? all.filter((k) => grid.own![k]) : all;
    const values = (deep.length >= 6 ? deep : all).map((k) => grid.heights[k]!).sort((a, b) => a - b);
    const median = values[values.length >> 1]!;
    if (median < OPEN) open += deep.length * area;
    const tower = !!grid.towers?.[all[0]!];
    if (median < OPEN || (all.length * area < minArea && !tower)) continue;
    fine ??= refine(grid, label, outline!, finer);
    // Traced on its own window, two cells wider than the part: along the outline cells take the nearest label.
    let [i0, i1, j0, j1] = [grid.cols, 0, grid.rows, 0];
    for (const k of all) {
      const i = k % grid.cols;
      const j = (k - i) / grid.cols;
      [i0, i1, j0, j1] = [Math.min(i0, i), Math.max(i1, i), Math.min(j0, j), Math.max(j1, j)];
    }
    [i0, j0, i1, j1] = [Math.max(0, i0 - 2), Math.max(0, j0 - 2), Math.min(grid.cols - 1, i1 + 2), Math.min(grid.rows - 1, j1 + 2)];
    const cols = (i1 - i0 + 1) * finer;
    const rows = (j1 - j0 + 1) * finer;
    const mask = new Uint8Array(cols * rows);
    for (let j = 0; j < rows; j++) {
      const row = (j0 * finer + j) * grid.cols * finer + i0 * finer;
      for (let i = 0; i < cols; i++) if (fine[row + i] === p) mask[j * cols + i] = 1;
    }
    const rings = traceRings(mask, cols, rows, grid.x0 + i0 * grid.cell, grid.z0 + j0 * grid.cell, cell)
      .map((ring) => (outline ? followOutline(ring, tolerance, outline) : simplifyRing(ring, tolerance)))
      .filter((ring) => Math.abs(signedArea(ring)) >= area * 2);
    if (!rings.length) continue;
    // The largest ring is the outline; the others, inside it, are holes.
    rings.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));
    parts.push({ rings, height: values[Math.floor((values.length - 1) * 0.95)]!, median, cells: all.length, ...(tower ? { tower: { eave: values[Math.floor(values.length * TOWER_EAVE)]!, top: values[values.length - 1]! } } : {}) });
  }
  return { parts, open };
}
