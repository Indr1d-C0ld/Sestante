import { equationOfTime, sunPosition } from "../core/solar.ts";
import { boundarySamples, fillRing } from "./analyze.ts";

/**
 * Heights from several plates of the same place. Each satellite looked from its own side, so a roof lands at
 * ground + shift + lean x height, with a shift and a lean of the plate's own: between two plates every roof moves in
 * proportion to its height, and the open ground does not. That gives all heights up to one common factor. The factor
 * comes from the shadows: the whole scene is lit with each plate's sun, and the ground turns from dark to bright where
 * the shadows end. One unknown for hundreds of buildings, and one independent answer per plate.
 *
 * Pure code on a grid of square cells, x east, y south. No height known beforehand is used.
 */
export type StereoPlate = {
  key: string;
  date: string | null;
  lum: Float32Array | Uint8Array;
  /** Photographs sewn into this plate, when more than one: which of them each cell shows, and the date of each. */
  parts?: { label: Uint8Array; dates: (string | null)[] };
};
/** `storeys` as written on the map, when they are. */
export type StereoFootprint = {
  id: string;
  rings: number[][];
  storeys?: number | null;
  /** Height the world gives it now, metres. Never a measure here: only a unit for the lean, when nothing else gives one. */
  now?: number;
};
export type StereoInput = {
  plates: StereoPlate[];
  w: number;
  h: number;
  /** Side of a cell, metres. */
  cell: number;
  lat: number;
  lon: number;
  footprints: StereoFootprint[];
  /** Cells whose darkness says nothing about shadows: water. */
  avoid?: Uint8Array;
};

export type ShadowStep = { scale: number; error: number; jump: number; width: number; hour: number; azimuth: number; altitude: number };
export type StereoPlateRead = {
  key: string;
  date: string | null;
  /** Which photograph of a sewn plate this row speaks of, and the share of the square it fills. Absent on a plate that is one photograph. */
  part?: number;
  covers?: number;
  /** The plate whose seams were used, when it is not this one. */
  seam?: string;
  /** Metres the plate shifts what stands, per metre of height, east and south. */
  leanX: number;
  leanZ: number;
  shiftX: number;
  shiftZ: number;
  /** Share of the roofs found where this geometry puts them: how far it describes the plate (`wholePlate`). */
  found: number;
  /** What this plate's shadows alone say of the common factor, over the one kept: 1 agrees. Null without a readable edge. */
  ratio: number | null;
  /** `usata` takes part in the factor; `lunga` its shadows end on walls, not on the ground; `data` the sun of its date cannot throw them. */
  state: "usata" | "senza bordo" | "lunga" | "discorde" | "data" | "senza data";
  /** Another plate that is this very photograph, published under a second date. */
  twin: string | null;
  step: ShadowStep | null;
};
export type StereoHeight = { id: string; h: number; spread: number; sure: boolean };
export type StereoResult = {
  heights: StereoHeight[];
  plates: StereoPlateRead[];
  /** Metres of the median building; null when nothing gives a unit and the heights stay in proportion only. */
  scale: number | null;
  /** The same from shadows alone and from mapped storeys alone. Kept is the geometric mean: each errs by a tenth, on its own. */
  shadowScale: number | null;
  floorScale: number | null;
  floorCount: number;
  /** Share of the roofs whose height stands out clearly. Under four fifths the town is too tangled for this method. */
  clear: number;
  /** Heights fit to be used in place of other sources. */
  sound: boolean;
  /**
   * Whether the plates can be laid on the ground: a shift does not depend on the metre, so it holds where the shadows
   * disagree on the heights, and with three photographs.
   */
  placed: boolean;
  /** The metres of the lean come from the heights the world has now: the roofs read the plate where those heights put them. */
  borrowed: boolean;
  /** Plates that agree on the factor, and how far apart they are, as a share. */
  agree: number;
  scatter: number;
  /** Largest difference of lean between two plates, metres per metre. */
  opening: number;
  /** Tilt of the heights found on the ground, metres from one side of the square to the other, and the share of it taken out. */
  tilt?: { x: number; y: number; sure: number };
  reason: string | null;
};

const SEARCH = 18;
const MARGIN = 21;
const REL_FROM = 0.1;
const REL_STEP = 0.05;
const REL = Array.from({ length: 65 }, (_, i) => REL_FROM + i * REL_STEP);
/** Every other height: enough while the plates are still being set in place. */
const REL_ROUGH = REL.filter((_, i) => i % 2 === 0);
/**
 * What the shadows say over what the laser says of the median roof, in eight European towns. In an invented town of plain
 * blocks it is 1. Real shadows are thrown by eaves and low wings, not by the middle of the roof: with the laser's true
 * surface in place of blocks it rises to 0.90-0.99, and the rest is lost to the errors of the single heights.
 */
export const SHADOW_SHORTFALL = 0.83;
/** Metres to the middle of the roof from the storeys on the map: what they were worth in seven of those centres. */
export const storeysHeight = (storeys: number) => (3.2 * storeys + 1.2) / 0.84;

/**
 * Height of one roof, in units of the median building, when the map also gives its storeys: the plates and the storeys
 * err independently, so their mean beats both once they share one unit. `perUnit` is what the unit is worth in storeys.
 * Half their disagreement joins the spread.
 */
export function withStoreys(rel: number, spread: number, storeys: number | null | undefined, perUnit: number | null) {
  if (!storeys || !perUnit || rel <= 0) return { rel, spread };
  const told = storeysHeight(storeys) / perUnit;
  return { rel: Math.sqrt(rel * told), spread: Math.max(spread, Math.abs(rel - told) / 2) };
}

const thin = <T,>(list: T[], limit: number) => (list.length <= limit ? list : Array.from({ length: limit }, (_, i) => list[Math.floor((i * list.length) / limit)]!));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Storeys are asked for the factor only when enough buildings carry them. */
const FLOORS_NEEDED = 20;
export const CLEAR_NEEDED = 0.8;
/** What the roofs must confirm of a plate to say that one geometry describes it: between whole passes and sewn ones, in seven European towns. */
export const FOUND_NEEDED = 0.7;
/**
 * What they must confirm when Esri says the plate is one photograph. Between a half and seven tenths the ground still falls
 * nearer the map than with the map laid on the roofs. A mosaic of unknown seams gets there too: without Esri's word it is not enough.
 */
export const PLACED_NEEDED = 0.5;
/** Whether one geometry describes the whole plate, so that its ground can be told from its roofs. */
export const wholePlate = (row: { found?: number; single?: boolean }) => (row.found ?? 0) >= (row.single ? PLACED_NEEDED : FOUND_NEEDED);
/** Whether the plates compared can be aligned to the ground. Measures made before the two were told apart go by their heights. */
export const canPlace = (summary: { sound: boolean; placed?: boolean }) => summary.placed ?? summary.sound;
/** Photographs the ground asks for, and the heights: with three the heights were 7-8 m off, the ground as good as with all. */
export const PLATES_FOR_GROUND = 3;
/** Roofs told apart, below which no comparison is worth anything. */
export const ROOFS_NEEDED = 25;
const PLATES_FOR_HEIGHTS = 4;
/**
 * Photographs whose shadows must agree on the metre. They count by degrees, so a clean edge in full agreement is worth one and
 * three ordinary ones about this much. Counted whole or not at all, one photograph on the edge decided a city: in 7 of 16
 * new centres the verdict changed when every height was multiplied by 1.03.
 */
const SHADOWS_NEEDED = 2.35;
/** Share of the readable photographs that must agree. */
const SHADOWS_SHARE = 0.43;
/** Agreement below which the storeys on the map can still contradict the shadows. */
const SHADOWS_FEW = 3.8;
/** As far apart as shadows and storeys may be, in logarithm, when the shadows have only just enough photographs. */
const APART = 0.2;
/**
 * Shadows and storeys err on their own by a tenth each. When they are further apart than that explains and only few
 * photographs back the shadows, one of the two is wrong and nothing tells which: in Marseille the heights came out 3.5 m off.
 * With more photographs the shadows have held against the storeys, as in Paris.
 */
export const contradicted = (agree: number, shadows: number | null, floors: number | null) =>
  agree < SHADOWS_FEW && shadows != null && floors != null && Math.abs(Math.log(shadows / floors)) > APART;
/** Plates disagree by up to a fifth on their own; a sun this far off is another day's. */
const WRONG_DATE = 1.35;
const SAME_PHOTO = 0.95;

const quantile = (values: number[], q: number) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))]! : 0;
};

/** Three box blurs, close to a Gaussian. */
export function blur(source: Float32Array | Uint8Array, w: number, h: number, sigma: number) {
  let a = Float32Array.from(source);
  if (sigma < 0.3) return a;
  let b = new Float32Array(a.length);
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let low = Math.floor(ideal);
  if (low % 2 === 0) low--;
  const small = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
  for (let pass = 0; pass < 3; pass++) {
    const r = ((pass < small ? low : low + 2) - 1) / 2;
    if (r < 1) continue;
    const n = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[o + clamp(i, 0, w - 1)]!;
      for (let x = 0; x < w; x++) {
        b[o + x] = sum / n;
        sum += a[o + Math.min(w - 1, x + r + 1)]! - a[o + Math.max(0, x - r)]!;
      }
    }
    [a, b] = [b, a];
    const run = new Float64Array(w);
    for (let i = -r; i <= r; i++) {
      const o = clamp(i, 0, h - 1) * w;
      for (let x = 0; x < w; x++) run[x]! += a[o + x]!;
    }
    for (let y = 0; y < h; y++) {
      const o = y * w;
      const add = Math.min(h - 1, y + r + 1) * w;
      const drop = Math.max(0, y - r) * w;
      for (let x = 0; x < w; x++) {
        b[o + x] = run[x]! / n;
        run[x]! += a[add + x]! - a[drop + x]!;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** Texture alone: slow changes of brightness taken out, contrast made even. One byte per cell. */
function texture(lum: Float32Array | Uint8Array, w: number, h: number, fine: number, broad: number, even: number) {
  const a = blur(lum, w, h, fine);
  const b = blur(lum, w, h, broad);
  const sq = new Float32Array(a.length);
  for (let k = 0; k < a.length; k++) {
    a[k]! -= b[k]!;
    sq[k] = a[k]! * a[k]!;
  }
  const power = blur(sq, w, h, even);
  const out = new Int8Array(a.length);
  for (let k = 0; k < a.length; k++) out[k] = clamp(Math.round((a[k]! / (Math.sqrt(Math.max(0, power[k]!)) + 3)) * 32), -127, 127);
  return out;
}

/** Strength of the edges against their surroundings, so that one white roof does not outshout a street. */
function edges(lum: Float32Array | Uint8Array, w: number, h: number, cell: number) {
  const l = new Float32Array(lum.length);
  for (let k = 0; k < l.length; k++) l[k] = Math.log(Math.max(0, lum[k]!) + 8);
  const s = blur(l, w, h, 0.48 / cell);
  const g = new Float32Array(l.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const k = y * w + x;
    const dx = s[k + 1]! - s[k - 1]! + 0.5 * (s[k + 1 - w]! - s[k - 1 - w]! + s[k + 1 + w]! - s[k - 1 + w]!);
    const dy = s[k + w]! - s[k - w]! + 0.5 * (s[k + w - 1]! - s[k - w - 1]! + s[k + w + 1]! - s[k - w + 1]!);
    g[k] = Math.hypot(dx, dy);
  }
  const mean = blur(g, w, h, 7 / cell);
  const out = new Uint8Array(l.length);
  for (let k = 0; k < l.length; k++) out[k] = Math.round(Math.min(3, g[k]! / (mean[k]! + 1e-3)) * 80);
  return out;
}

type Patch = { x: Int32Array; y: Int32Array; cx: Int32Array; cy: Int32Array };
type Roof = Patch & { id: string; ox: Float32Array; oy: Float32Array; area: number; index: number };
/** `seen` marks the cells a photograph covers, when it does not cover them all. */
type Frame = { fine: Int8Array; coarse: Int8Array; edge: Uint8Array; seen?: Uint8Array };
/** One photograph: a whole plate, or its part of a sewn one. */
type View = { key: string; date: string | null; lum: Float32Array | Uint8Array; plate: number; part: number; covers: number; seen?: Uint8Array; seam?: string };
const COARSE = 4;

function patchOf(cells: number[], w: number, limit: number): Patch {
  const n = Math.min(limit, cells.length);
  const x = new Int32Array(n);
  const y = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = cells[Math.floor((i * cells.length) / n)]!;
    x[i] = k % w;
    y[i] = Math.floor(k / w);
  }
  const seen = new Set<number>();
  const cw = Math.ceil(w / COARSE);
  for (const k of cells) seen.add(Math.floor(Math.floor(k / w) / COARSE) * cw + Math.floor((k % w) / COARSE));
  const list = [...seen];
  const m = Math.min(220, list.length);
  const cx = new Int32Array(m);
  const cy = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    const k = list[Math.floor((i * list.length) / m)]!;
    cx[i] = k % cw;
    cy[i] = Math.floor(k / cw);
  }
  return { x, y, cx, cy };
}

/** Correlation of a patch of one image with another, moved by whole cells. */
function correlate(t: Float32Array, image: Int8Array, w: number, h: number, xs: Int32Array, ys: Int32Array, dx: number, dy: number) {
  let s = 0;
  let q = 0;
  let p = 0;
  const n = t.length;
  for (let i = 0; i < n; i++) {
    const x = xs[i]! + dx;
    const y = ys[i]! + dy;
    if (x < 0 || y < 0 || x >= w || y >= h) return -1;
    const v = image[y * w + x]!;
    s += v;
    q += v * v;
    p += v * t[i]!;
  }
  return p / Math.sqrt(Math.max(1, q - (s * s) / n));
}

function template(image: Int8Array, w: number, xs: Int32Array, ys: Int32Array) {
  const n = xs.length;
  const t = new Float32Array(n);
  let s = 0;
  for (let i = 0; i < n; i++) s += t[i] = image[ys[i]! * w + xs[i]!]!;
  let q = 0;
  for (let i = 0; i < n; i++) {
    t[i]! -= s / n;
    q += t[i]! * t[i]!;
  }
  const f = 1 / Math.sqrt(Math.max(1, q));
  for (let i = 0; i < n; i++) t[i]! *= f;
  return t;
}

/** Share of a patch, moved by some metres, that a photograph covers. */
function coverage(seen: Uint8Array | undefined, p: Patch, w: number, h: number, dx: number, dy: number) {
  if (!seen) return 1;
  let n = 0;
  for (let i = 0; i < p.x.length; i++) {
    const x = clamp(p.x[i]! + dx, 0, w - 1);
    const y = clamp(p.y[i]! + dy, 0, h - 1);
    n += seen[y * w + x]!;
  }
  return n / p.x.length;
}

/** Where a patch of plate a is found in plate b: shift in metres, how alike, and how far ahead of the second best place. */
function match(a: Frame, b: Frame, p: Patch, w: number, h: number, cell: number): [number, number, number] {
  if (coverage(a.seen, p, w, h, 0, 0) < 0.9 || coverage(b.seen, p, w, h, 0, 0) < 0.5) return [0, 0, 0];
  const cw = Math.ceil(w / COARSE);
  const ch = Math.ceil(h / COARSE);
  const r = Math.ceil(SEARCH / cell / COARSE);
  const side = 2 * r + 1;
  const ct = template(a.coarse, cw, p.cx, p.cy);
  const map = new Float32Array(side * side);
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) map[j * side + i] = correlate(ct, b.coarse, cw, ch, p.cx, p.cy, i - r, j - r);
  const peaks: { v: number; i: number; j: number }[] = [];
  for (let j = 1; j < side - 1; j++) for (let i = 1; i < side - 1; i++) {
    const v = map[j * side + i]!;
    let top = true;
    for (let q = -1; q <= 1 && top; q++) for (let o = -1; o <= 1; o++) if ((q || o) && map[(j + q) * side + i + o]! > v) top = false;
    if (top) peaks.push({ v, i, j });
  }
  peaks.sort((m, n) => n.v - m.v);
  const t = template(a.fine, w, p.x, p.y);
  const found: { v: number; x: number; y: number }[] = [];
  for (const peak of peaks.slice(0, 4)) {
    let [x, y] = [(peak.i - r) * COARSE, (peak.j - r) * COARSE];
    let v = -1;
    for (const [reach, step] of [[6, 2], [1, 1], [1, 1]] as const) {
      let [bx, by] = [x, y];
      v = -1;
      for (let dy = -reach; dy <= reach; dy += step) for (let dx = -reach; dx <= reach; dx += step) {
        const c = correlate(t, b.fine, w, h, p.x, p.y, x + dx, y + dy);
        if (c > v) [v, bx, by] = [c, x + dx, y + dy];
      }
      [x, y] = [bx, by];
    }
    found.push({ v, x, y });
  }
  found.sort((m, n) => n.v - m.v);
  const best = found[0];
  if (!best || best.v <= 0) return [0, 0, 0];
  const rival = found.find((f) => Math.hypot(f.x - best.x, f.y - best.y) * cell > 2);
  const lead = best.v - Math.max(0, rival?.v ?? 0);
  return [best.x * cell, best.y * cell, clamp((best.v - 0.25) / 0.5, 0, 1) * clamp(lead / 0.15, 0, 1)];
}

/**
 * How alike two plates are, tile by tile, without moving either: the median over tiles of 20 m. The same photograph
 * published twice gives 0.99 or more even when part of it was replaced; two passes from nearly the same side stay under
 * 0.86, because cars, awnings and shadows moved.
 */
export function likeness(a: Int8Array, b: Int8Array, w: number, h: number, tile: number, seen: (Uint8Array | undefined)[] = []) {
  const values: number[] = [];
  for (let y = 0; y + tile <= h; y += tile * 2) for (let x = 0; x + tile <= w; x += tile * 2) {
    const corners = [y * w + x, y * w + x + tile - 1, (y + tile - 1) * w + x, (y + tile - 1) * w + x + tile - 1];
    if (seen.some((s) => s && corners.some((k) => !s[k]))) continue;
    let [n, sa, sb, aa, bb, ab] = [0, 0, 0, 0, 0, 0];
    for (let q = y; q < y + tile; q += 2) for (let p = x; p < x + tile; p++) {
      const u = a[q * w + p]!;
      const v = b[q * w + p]!;
      n++;
      sa += u;
      sb += v;
      aa += u * u;
      bb += v * v;
      ab += u * v;
    }
    values.push((ab - (sa * sb) / n) / Math.sqrt(Math.max(1, aa - (sa * sa) / n) * Math.max(1, bb - (sb * sb) / n)));
  }
  return values.length < 5 ? 0 : quantile(values, 0.5);
}

/** Gaussian elimination with two right-hand columns. */
function solve2(A: Float64Array, b: Float64Array, n: number) {
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]!) > Math.abs(A[p * n + c]!)) p = r;
    if (p !== c) {
      for (let k = 0; k < n; k++) [A[c * n + k], A[p * n + k]] = [A[p * n + k]!, A[c * n + k]!];
      for (let k = 0; k < 2; k++) [b[c * 2 + k], b[p * 2 + k]] = [b[p * 2 + k]!, b[c * 2 + k]!];
    }
    const d = A[c * n + c]! || 1e-9;
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c]! / d;
      if (!f) continue;
      for (let k = c; k < n; k++) A[r * n + k]! -= f * A[c * n + k]!;
      b[r * 2]! -= f * b[c * 2]!;
      b[r * 2 + 1]! -= f * b[c * 2 + 1]!;
    }
  }
  for (let c = n - 1; c >= 0; c--) for (let k = 0; k < 2; k++) {
    let v = b[c * 2 + k]!;
    for (let j = c + 1; j < n; j++) v -= A[c * n + j]! * b[j * 2 + k]!;
    b[c * 2 + k] = v / (A[c * n + c]! || 1e-9);
  }
  return b;
}

export type Geometry = { sx: Float64Array; sy: Float64Array; lx: Float64Array; ly: Float64Array };

/**
 * Shift and lean of every plate from the movements between pairs, roofs and ground together. The ground has height zero:
 * it fixes the origin and the sign, which roofs of similar height leave open.
 */
function untangle(moves: Float64Array[], pairs: [number, number][], plates: number, roofs: number, count: number): Geometry | null {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let best: { cost: number; g: Geometry } | null = null;
  const m = 2 * plates;
  for (let start = 0; start < 6; start++) {
    const h = new Float64Array(count);
    for (let q = 0; q < roofs; q++) h[q] = 0.6 + random() * 0.8;
    const W = moves.map((row) => Float64Array.from({ length: count }, (_, q) => row[q * 3 + 2]! * (q < roofs ? 1 : 0.7)));
    let sol: Float64Array = new Float64Array(m * 2);
    for (let it = 0; it < 60; it++) {
      const A = new Float64Array(m * m);
      const b = new Float64Array(m * 2);
      pairs.forEach(([i, j], p) => {
        let [a0, a1, a2, x0, x1, y0, y1] = [0, 0, 0, 0, 0, 0, 0];
        for (let q = 0; q < count; q++) {
          const w = W[p]![q]!;
          if (!w) continue;
          const [dx, dy, v] = [moves[p]![q * 3]!, moves[p]![q * 3 + 1]!, h[q]!];
          a0 += w;
          a1 += w * v;
          a2 += w * v * v;
          x0 += w * dx;
          x1 += w * v * dx;
          y0 += w * dy;
          y1 += w * v * dy;
        }
        for (const [u, su] of [[i, -1], [j, 1]] as const) {
          b[u * 2]! += su * x0;
          b[u * 2 + 1]! += su * y0;
          b[(plates + u) * 2]! += su * x1;
          b[(plates + u) * 2 + 1]! += su * y1;
          for (const [o, so] of [[i, -1], [j, 1]] as const) {
            const k = su * so;
            A[u * m + o]! += k * a0;
            A[u * m + plates + o]! += k * a1;
            A[(plates + u) * m + o]! += k * a1;
            A[(plates + u) * m + plates + o]! += k * a2;
          }
        }
      });
      for (let k = 0; k < m; k++) A[k * m + k]! += 1e-3;
      sol = solve2(A, b, m);
      const num = new Float64Array(roofs);
      const den = new Float64Array(roofs);
      pairs.forEach(([i, j], p) => {
        const lx = sol[(plates + j) * 2]! - sol[(plates + i) * 2]!;
        const ly = sol[(plates + j) * 2 + 1]! - sol[(plates + i) * 2 + 1]!;
        const sx = sol[j * 2]! - sol[i * 2]!;
        const sy = sol[j * 2 + 1]! - sol[i * 2 + 1]!;
        for (let q = 0; q < roofs; q++) {
          const w = W[p]![q]!;
          num[q]! += w * ((moves[p]![q * 3]! - sx) * lx + (moves[p]![q * 3 + 1]! - sy) * ly);
          den[q]! += w * (lx * lx + ly * ly);
        }
      });
      const known: number[] = [];
      const floor = quantile([...den], 0.15);
      for (let q = 0; q < roofs; q++) {
        h[q] = num[q]! / (den[q]! + 1e-9);
        if (den[q]! > floor) known.push(h[q]!);
      }
      const mid = quantile(known, 0.5);
      const unit = Math.abs(mid) > 1e-3 ? mid : 1e-3;
      for (let q = 0; q < roofs; q++) h[q] = clamp(h[q]! / unit, -1, 6);
      const c = Math.max(0.8, 4 - 0.12 * it);
      pairs.forEach(([i, j], p) => {
        for (let q = 0; q < count; q++) {
          const at = (k: number) => sol[j * 2 + k]! - sol[i * 2 + k]! + (sol[(plates + j) * 2 + k]! - sol[(plates + i) * 2 + k]!) * unit * h[q]!;
          const r = Math.hypot(moves[p]![q * 3]! - at(0), moves[p]![q * 3 + 1]! - at(1));
          W[p]![q] = (moves[p]![q * 3 + 2]! * (q < roofs ? 1 : 0.7)) / (1 + (r / c) ** 2);
        }
      });
      for (let u = 0; u < plates; u++) for (let k = 0; k < 2; k++) sol[(plates + u) * 2 + k]! *= unit;
    }
    let cost = 0;
    let total = 0;
    pairs.forEach(([i, j], p) => {
      for (let q = 0; q < count; q++) {
        const w = moves[p]![q * 3 + 2]!;
        const at = (k: number) => sol[j * 2 + k]! - sol[i * 2 + k]! + (sol[(plates + j) * 2 + k]! - sol[(plates + i) * 2 + k]!) * h[q]!;
        cost += w * Math.log1p((Math.hypot(moves[p]![q * 3]! - at(0), moves[p]![q * 3 + 1]! - at(1)) / 0.8) ** 2);
        total += w;
      }
    });
    if (!total) return null;
    if (!best || cost / total < best.cost) {
      const pick = (from: number, k: number) => Float64Array.from({ length: plates }, (_, u) => sol[(from + u) * 2 + k]!);
      best = { cost: cost / total, g: { sx: pick(0, 0), sy: pick(0, 1), lx: pick(plates, 0), ly: pick(plates, 1) } };
    }
  }
  return best!.g;
}

/** Reads a patch in every plate where a given height puts it, as unit vectors. */
function readAt(frames: Frame[], roof: Patch, g: Geometry, rel: number, w: number, h: number, cell: number, into: Float32Array) {
  const n = roof.x.length;
  for (let k = 0; k < frames.length; k++) {
    const image = frames[k]!.fine;
    const dx = (g.sx[k]! + g.lx[k]! * rel) / cell;
    const dy = (g.sy[k]! + g.ly[k]! * rel) / cell;
    const o = k * n;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const x = clamp(roof.x[i]! + dx, 0, w - 1.01);
      const y = clamp(roof.y[i]! + dy, 0, h - 1.01);
      const ix = x | 0;
      const iy = y | 0;
      const fx = x - ix;
      const fy = y - iy;
      const c = iy * w + ix;
      s += into[o + i] = (image[c]! * (1 - fx) + image[c + 1]! * fx) * (1 - fy) + (image[c + w]! * (1 - fx) + image[c + w + 1]! * fx) * fy;
    }
    let q = 0;
    for (let i = 0; i < n; i++) {
      into[o + i]! -= s / n;
      q += into[o + i]! ** 2;
    }
    const f = 1 / Math.sqrt(q + 1e-6);
    for (let i = 0; i < n; i++) into[o + i]! *= f;
  }
}

const dotRows = (F: Float32Array, a: number, b: number, n: number) => {
  let s = 0;
  for (let i = 0, p = a * n, q = b * n; i < n; i++) s += F[p + i]! * F[q + i]!;
  return s;
};

/** The photographs that show a roof, by their place in the list, with their geometry alone. */
function seers(frames: Frame[], roof: Patch, g: Geometry, rel: number, w: number, h: number, cell: number) {
  const index = frames.flatMap((f, k) => (coverage(f.seen, roof, w, h, Math.round((g.sx[k]! + g.lx[k]! * rel) / cell), Math.round((g.sy[k]! + g.ly[k]! * rel) / cell)) >= 0.9 ? [k] : []));
  if (index.length === frames.length) return { index, frames, g };
  const some = (v: Float64Array) => Float64Array.from(index, (k) => v[k]!);
  return { index, frames: index.map((k) => frames[k]!), g: { sx: some(g.sx), sy: some(g.sy), lx: some(g.lx), ly: some(g.ly) } };
}

/**
 * Tries every height for one roof: at the right one all plates show the same roof. Each pair of plates adds the
 * likelihood of its own correlation, so a plate in which the roof was rebuilt is only silent, not misleading.
 */
/** Fewer plates than this and leaving one out says nothing of the rest. */
const PLATES_FOR_TILT = 5;
/** Measures on open ground that a tilt needs. */
const GROUND_FOR_TILT = 25;
/** Metres beyond which a movement counts less and less: a car park, a shadow of another hour. */
const TILT_LOOSE = 0.4;

export type GroundMove = { i: number; j: number; x: number; y: number; dx: number; dy: number; w: number };

/**
 * How much the heights lean over the square, per metre east and south, in the units of `g`. Plates are laid on the map by
 * a terrain model of their own and stretch a little against each other, and a stretch along the lean looks just like roofs
 * growing taller from one side to the other: the roofs cannot tell, the open ground between them can. `sure` is the share
 * of the tilt worth believing: what is left once the scatter, leaving out one plate at a time, is taken from it.
 */
export function groundTilt(moves: GroundMove[], plates: number, size: number, g: { lx: Float64Array; ly: Float64Array }): { x: number; y: number; sure: number } | null {
  if (plates < PLATES_FOR_TILT || moves.length < GROUND_FOR_TILT) return null;
  const solve = (left: number) => {
    const rows = moves.filter((m) => m.i !== left && m.j !== left);
    const pairs = new Map<number, number>();
    for (const m of rows) if (!pairs.has(m.i * plates + m.j)) pairs.set(m.i * plates + m.j, 2 * plates + pairs.size);
    // A stretch east and one south for every plate, and a shift for every pair.
    const n = 2 * plates + pairs.size;
    let k: Float64Array = new Float64Array(n * 2);
    let weight = rows.map((m) => m.w);
    for (let it = 0; it < 12; it++) {
      const A = new Float64Array(n * n);
      const b = new Float64Array(n * 2);
      for (let c = 0; c < n; c++) A[c * n + c] = c < 2 * plates ? 0.02 * size * size : 1e-6;
      const terms = (m: GroundMove) => [[2 * m.j, m.x], [2 * m.j + 1, m.y], [2 * m.i, -m.x], [2 * m.i + 1, -m.y], [pairs.get(m.i * plates + m.j)!, 1]] as const;
      rows.forEach((m, r) => {
        const of = terms(m);
        for (const [c, v] of of) {
          for (const [d, u] of of) A[c * n + d]! += weight[r]! * v * u;
          b[c * 2]! += weight[r]! * v * m.dx;
          b[c * 2 + 1]! += weight[r]! * v * m.dy;
        }
      });
      k = solve2(A, b, n);
      weight = rows.map((m) => {
        let [ex, ey] = [m.dx, m.dy];
        for (const [c, v] of terms(m)) {
          ex -= v * k[c * 2]!;
          ey -= v * k[c * 2 + 1]!;
        }
        return m.w / Math.sqrt(1 + (ex * ex + ey * ey) / TILT_LOOSE ** 2);
      });
    }
    const kept = Array.from({ length: plates }, (_, p) => p).filter((p) => p !== left);
    const mx = kept.reduce((s, p) => s + g.lx[p]!, 0) / kept.length;
    const my = kept.reduce((s, p) => s + g.ly[p]!, 0) / kept.length;
    let [x, y, all] = [0, 0, 0];
    for (const p of kept) {
      const [lx, ly] = [g.lx[p]! - mx, g.ly[p]! - my];
      x += k[4 * p]! * lx + k[4 * p + 1]! * ly;
      y += k[4 * p + 2]! * lx + k[4 * p + 3]! * ly;
      all += lx * lx + ly * ly;
    }
    return { x: x / (all + 1e-9), y: y / (all + 1e-9) };
  };
  const whole = solve(-1);
  const without = Array.from({ length: plates }, (_, p) => solve(p));
  const mean = { x: without.reduce((s, v) => s + v.x, 0) / plates, y: without.reduce((s, v) => s + v.y, 0) / plates };
  const doubt = ((plates - 1) / plates) * without.reduce((s, v) => s + (v.x - mean.x) ** 2 + (v.y - mean.y) ** 2, 0);
  return { ...whole, sure: Math.max(0, 1 - doubt / (whole.x ** 2 + whole.y ** 2 + 1e-12)) };
}

/**
 * How streets and yards moved from one plate to another beyond the shift the whole plate has, in windows of 150 m. Left
 * out is the ground any building may cover in either plate, leaning as they do with half again the `usual` height.
 */
function streetMoves(frames: Frame[], built: Uint8Array, g: Geometry, usual: number, w: number, h: number, cell: number, avoid: Uint8Array | undefined, comparable: (i: number, j: number) => boolean): GroundMove[] {
  const hiddenIn = frames.map((_, p) => {
    const out = new Uint8Array(w * h);
    const [lx, ly] = [(g.lx[p]! * usual * 1.5) / cell, (g.ly[p]! * usual * 1.5) / cell];
    const steps = Math.max(1, Math.ceil(Math.hypot(lx, ly) / 2));
    for (let s = 0; s <= steps; s++) {
      const dx = Math.round((lx * s) / steps);
      const dy = Math.round((ly * s) / steps);
      for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(w, w - dx); x++) if (built[y * w + x]) out[(y + dy) * w + x + dx] = 1;
    }
    return out;
  });
  const side = Math.round(150 / cell);
  const rim = Math.round(24 / cell);
  const reach = Math.round(5 / cell / 2) * 2;
  const across = reach + 1;
  const out: GroundMove[] = [];
  for (let i = 0; i < frames.length; i++) for (let j = i + 1; j < frames.length; j++) {
    if (!comparable(i, j)) continue;
    const [ax, ay, bx, by] = [g.sx[i]!, g.sy[i]!, g.sx[j]!, g.sy[j]!].map((v) => Math.round(v / cell)) as [number, number, number, number];
    for (let y0 = rim; y0 + side <= h - rim; y0 += side >> 1) for (let x0 = rim; x0 + side <= w - rim; x0 += side >> 1) {
      const cells: number[] = [];
      for (let y = y0; y < y0 + side; y += 2) for (let x = x0; x < x0 + side; x += 2) {
        const k = y * w + x;
        if (built[k] || hiddenIn[i]![k] || hiddenIn[j]![k] || avoid?.[k]) continue;
        if (frames[i]!.seen && !frames[i]!.seen![(y + ay) * w + x + ax]) continue;
        if (frames[j]!.seen && !frames[j]!.seen![(y + by) * w + x + bx]) continue;
        cells.push(k);
      }
      if (cells.length < 900) continue;
      const sample = (limit: number) => {
        const list = thin(cells, limit);
        const [xs, ys] = [Int32Array.from(list, (k) => (k % w) + ax), Int32Array.from(list, (k) => Math.floor(k / w) + ay)];
        const of = template(frames[i]!.fine, w, xs, ys);
        return (dx: number, dy: number) => correlate(of, frames[j]!.fine, w, h, xs, ys, bx - ax + dx, by - ay + dy);
      };
      const rough = sample(1500);
      const map = new Float32Array(across * across);
      for (let q = 0; q < map.length; q++) map[q] = rough((q % across) * 2 - reach, Math.floor(q / across) * 2 - reach);
      const fine = sample(5000);
      let best = { v: -1, x: 0, y: 0 };
      for (const q of [...map.keys()].sort((m, n) => map[n]! - map[m]!).slice(0, 4)) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const [x, y] = [(q % across) * 2 - reach + dx, Math.floor(q / across) * 2 - reach + dy];
        const v = fine(x, y);
        if (v > best.v) best = { v, x, y };
      }
      if (best.v < 0.25 || Math.max(Math.abs(best.x), Math.abs(best.y)) > reach - 2) continue;
      let rival = -1;
      for (let q = 0; q < map.length; q++) if (Math.hypot((q % across) * 2 - reach - best.x, Math.floor(q / across) * 2 - reach - best.y) > 4) rival = Math.max(rival, map[q]!);
      if (best.v - rival < 0.05) continue;
      const between = (before: number, after: number) => {
        const bend = before - 2 * best.v + after;
        return bend < -1e-6 ? clamp((0.5 * (before - after)) / bend, -0.5, 0.5) : 0;
      };
      const dx = best.x + between(fine(best.x - 1, best.y), fine(best.x + 1, best.y));
      const dy = best.y + between(fine(best.x, best.y - 1), fine(best.x, best.y + 1));
      out.push({ i, j, x: (x0 + side / 2) * cell, y: (y0 + side / 2) * cell, dx: dx * cell, dy: dy * cell, w: best.v ** 2 });
    }
  }
  return out;
}

function sweep(frames: Frame[], roof: Roof, g: Geometry, w: number, h: number, cell: number, edgeWeight: number, rels: number[]) {
  const K = frames.length;
  const n = roof.x.length;
  const F = new Float32Array(K * n);
  const pairs: [number, number, number][] = [];
  let widest = 0;
  for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) widest = Math.max(widest, Math.hypot(g.lx[a]! - g.lx[b]!, g.ly[a]! - g.ly[b]!));
  let total = 0;
  for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) {
    const d = Math.hypot(g.lx[a]! - g.lx[b]!, g.ly[a]! - g.ly[b]!);
    const v = d / (d + 0.1 * widest + 1e-9);
    pairs.push([a, b, v]);
    total += v;
  }
  const score = new Float64Array(rels.length);
  const rim = new Float64Array(rels.length);
  rels.forEach((rel, i) => {
    readAt(frames, roof, g, rel, w, h, cell, F);
    for (const [a, b, v] of pairs) {
      const c = clamp(dotRows(F, a, b, n), 0, 0.95);
      score[i]! += (v * -Math.log(1 - c * c + 1e-3)) / total;
    }
    if (!edgeWeight) return;
    let e = 0;
    for (let k = 0; k < K; k++) {
      const dx = (g.sx[k]! + g.lx[k]! * rel) / cell;
      const dy = (g.sy[k]! + g.ly[k]! * rel) / cell;
      for (let j = 0; j < roof.ox.length; j++) {
        const x = clamp(Math.round(roof.ox[j]! + dx), 0, w - 1);
        const y = clamp(Math.round(roof.oy[j]! + dy), 0, h - 1);
        e += frames[k]!.edge[y * w + x]!;
      }
    }
    rim[i] = e / (80 * K * Math.max(1, roof.ox.length));
  });
  if (edgeWeight) {
    const usual = quantile([...rim], 0.5);
    for (let i = 0; i < score.length; i++) score[i]! += edgeWeight * (rim[i]! - usual);
  }
  return score;
}

type Pick = { rel: number; sure: boolean; spread: number };

function pick(score: Float64Array, rels: number[]): Pick {
  const step = rels[1]! - rels[0]!;
  let i = 0;
  for (let k = 1; k < score.length; k++) if (score[k]! > score[i]!) i = k;
  const peak = score[i]!;
  let rival = -Infinity;
  for (let k = 0; k < score.length; k++) if (Math.abs(k - i) * step > 0.29) rival = Math.max(rival, score[k]!);
  const usual = quantile([...score], 0.5);
  const inside = i > 0 && i < score.length - 1;
  let rel = rels[i]!;
  if (inside) {
    const bend = score[i - 1]! - 2 * peak + score[i + 1]!;
    if (bend < 0) rel += (0.5 * (score[i - 1]! - score[i + 1]!) * step) / bend;
  }
  // Heights nearly as good as the best one: half the width of that band.
  const near = peak - 0.3 * (peak - usual);
  let [a, b] = [i, i];
  while (a > 0 && score[a - 1]! > near) a--;
  while (b < score.length - 1 && score[b + 1]! > near) b++;
  return { rel, sure: inside && peak - rival > 0.02 && peak - usual > 0.08, spread: ((b - a + 1) * step) / 2 };
}

/**
 * Where all the plates together stand on the map: a shift and a lean common to all, which comparing plates with each
 * other cannot see. On one plate a shift and a lean look alike when buildings are of similar height; here the outlines
 * must fall on edges in every plate at once, each with its own lean and with heights already told apart.
 */
function settle(frames: Frame[], roofs: Roof[], picks: Pick[], g: Geometry, w: number, h: number, cell: number, wide: boolean) {
  const pts: number[] = [];
  roofs.forEach((roof, q) => {
    if (picks[q]!.sure) for (let j = 0; j < roof.ox.length; j++) pts.push(roof.ox[j]!, roof.oy[j]!, picks[q]!.rel);
  });
  const all = pts.length / 3;
  if (all < 200) return 0;
  const K = frames.length;
  const evaluate = (c: number[], limit: number) => {
    const n = Math.min(limit, all);
    let v = 0;
    for (let k = 0; k < K; k++) {
      const edge = frames[k]!.edge;
      const [sx, sy, lx, ly] = [(g.sx[k]! + c[0]!) / cell, (g.sy[k]! + c[1]!) / cell, (g.lx[k]! + c[2]!) / cell, (g.ly[k]! + c[3]!) / cell];
      for (let i = 0; i < n; i++) {
        const p = Math.floor((i * all) / n) * 3;
        const x = clamp((pts[p]! + sx + lx * pts[p + 2]! + 0.5) | 0, 0, w - 1);
        const y = clamp((pts[p + 1]! + sy + ly * pts[p + 2]! + 0.5) | 0, 0, h - 1);
        v += edge[y * w + x]!;
      }
    }
    return v / (n * K * 80);
  };
  const range = (r: number, s: number) => Array.from({ length: Math.round((2 * r) / s) + 1 }, (_, i) => -r + i * s);
  const [roofSteps, leanSteps] = wide ? [range(6, 1), range(6, 1.5)] : [range(2, 1), range(2, 1)];
  let top: { c: number[]; v: number }[] = [];
  // Searched by where a roof of middle height lands, and how far from it the ground lies.
  for (const lx of leanSteps) for (const ly of leanSteps) for (const a of roofSteps) for (const b of roofSteps) {
    const c = [a - lx, b - ly, lx, ly];
    top.push({ c, v: evaluate(c, 500) });
  }
  top = top.sort((a, b) => b.v - a.v).slice(0, 10);
  for (let round = 0; round < 4; round++) {
    const d = 0.5 ** round;
    const next: { c: number[]; v: number }[] = [];
    for (const { c } of top) for (const lx of [-0.8 * d, 0, 0.8 * d]) for (const ly of [-0.8 * d, 0, 0.8 * d]) for (const a of [-0.6 * d, 0, 0.6 * d]) for (const b of [-0.6 * d, 0, 0.6 * d]) {
      const q = [c[0]! + a - lx, c[1]! + b - ly, c[2]! + lx, c[3]! + ly];
      next.push({ c: q, v: evaluate(q, 3500) });
    }
    top = next.sort((a, b) => b.v - a.v).slice(0, 4);
  }
  const c = top[0]!.c;
  for (let k = 0; k < K; k++) {
    g.sx[k]! += c[0]!;
    g.sy[k]! += c[1]!;
    g.lx[k]! += c[2]!;
    g.ly[k]! += c[3]!;
  }
  return top[0]!.v;
}

/** Corrects each plate's shift and lean with what its roofs still miss, against the mean of the other plates. */
function tighten(all: Frame[], roofs: Roof[], picks: Pick[], whole: Geometry, w: number, h: number, cell: number) {
  const R = 4;
  const rows: [number, number, number, number][][] = all.map(() => []);
  roofs.forEach((roof, q) => {
    if (!picks[q]!.sure) return;
    const n = roof.x.length;
    const rel = picks[q]!.rel;
    const { index, frames, g } = seers(all, roof, whole, rel, w, h, cell);
    const K = frames.length;
    const F = new Float32Array(K * n);
    readAt(frames, roof, g, rel, w, h, cell, F);
    const xs = new Int32Array(n);
    const ys = new Int32Array(n);
    for (let k = 0; k < K; k++) {
      const mean = new Float32Array(n);
      let weight = 0;
      for (let o = 0; o < K; o++) {
        if (o === k) continue;
        const c = Math.max(0, dotRows(F, k, o, n));
        weight += c;
        for (let i = 0; i < n; i++) mean[i]! += c * F[o * n + i]!;
      }
      if (weight < 0.15) continue;
      let s = 0;
      for (let i = 0; i < n; i++) s += mean[i]!;
      let len = 0;
      for (let i = 0; i < n; i++) len += (mean[i]! -= s / n) ** 2;
      for (let i = 0; i < n; i++) mean[i]! /= Math.sqrt(len + 1e-9);
      const dx = Math.round((g.sx[k]! + g.lx[k]! * rel) / cell);
      const dy = Math.round((g.sy[k]! + g.ly[k]! * rel) / cell);
      for (let i = 0; i < n; i++) {
        xs[i] = roof.x[i]! + dx;
        ys[i] = roof.y[i]! + dy;
      }
      const map = new Float32Array((2 * R + 1) ** 2);
      let at = 0;
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const o = (j + R) * (2 * R + 1) + i + R;
        map[o] = correlate(mean, frames[k]!.fine, w, h, xs, ys, i, j);
        if (map[o]! > map[at]!) at = o;
      }
      const side = 2 * R + 1;
      const [i, j] = [at % side, Math.floor(at / side)];
      if (i < 1 || j < 1 || i > side - 2 || j > side - 2) continue;
      const v = map[at]!;
      const fit = (l: number, r: number) => (0.5 * (l - r)) / (l - 2 * v + r - 1e-9);
      const ex = (dx + i - R + fit(map[at - 1]!, map[at + 1]!)) * cell - (g.sx[k]! + g.lx[k]! * rel);
      const ey = (dy + j - R + fit(map[at - side]!, map[at + side]!)) * cell - (g.sy[k]! + g.ly[k]! * rel);
      rows[index[k]!]!.push([rel, ex, ey, Math.max(0, v - 0.35)]);
    }
  });
  const fix = rows.map((list) => {
    let c = [0, 0, 0, 0];
    for (let it = 0; it < 15; it++) {
      let [a0, a1, a2, x0, x1, y0, y1] = [1e-3, 0, 1e-3, 0, 0, 0, 0];
      for (const [rel, ex, ey, v] of list) {
        const r = it ? Math.hypot(ex - c[0]! - c[2]! * rel, ey - c[1]! - c[3]! * rel) : 0;
        const u = v / (1 + (r / 0.5) ** 2);
        a0 += u;
        a1 += u * rel;
        a2 += u * rel * rel;
        x0 += u * ex;
        x1 += u * rel * ex;
        y0 += u * ey;
        y1 += u * rel * ey;
      }
      const d = a0 * a2 - a1 * a1;
      c = [(x0 * a2 - x1 * a1) / d, (y0 * a2 - y1 * a1) / d, (x1 * a0 - x0 * a1) / d, (y1 * a0 - y0 * a1) / d];
    }
    return list.length >= 12 ? c : [0, 0, 0, 0];
  });
  // What all plates share is the outlines' business, not this step's.
  const share = [0, 1, 2, 3].map((q) => fix.reduce((s, c) => s + c[q]!, 0) / all.length);
  fix.forEach((c, k) => {
    whole.sx[k]! += c[0]! - share[0]!;
    whole.sy[k]! += c[1]! - share[1]!;
    whole.lx[k]! += c[2]! - share[2]!;
    whole.ly[k]! += c[3]! - share[3]!;
  });
}

/** Metres around the expected place within which a roof is looked for, and within which it counts as found there. */
const REACH = 8;
const FOUND = 1.2;

/**
 * Share of the roofs that each plate shows where its own geometry puts them, looked for as the other plates together
 * show them. The others vote by how well they agree among themselves, never by likeness to the plate on trial. One pass
 * of a satellite scores 0.7 to 1; a plate sewn together from two passes has a geometry for each, and no single one can
 * place more than some six roofs in ten.
 */
function foundShares(all: Frame[], roofs: Roof[], picks: Pick[], whole: Geometry, w: number, h: number, cell: number) {
  const R = Math.round(REACH / cell / 2) * 2;
  const tried = new Float64Array(all.length);
  const found = new Float64Array(all.length);
  for (const { roof, rel } of thin(roofs.flatMap((roof, q) => (picks[q]!.sure ? [{ roof, rel: picks[q]!.rel }] : [])), 80)) {
    const n = roof.x.length;
    const { index, frames, g } = seers(all, roof, whole, rel, w, h, cell);
    const K = frames.length;
    const F = new Float32Array(K * n);
    readAt(frames, roof, g, rel, w, h, cell, F);
    const alike = new Float64Array(K * K);
    for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) alike[a * K + b] = alike[b * K + a] = Math.max(0, dotRows(F, a, b, n));
    const xs = new Int32Array(n);
    const ys = new Int32Array(n);
    for (let k = 0; k < K; k++) {
      const mean = new Float32Array(n);
      let weight = 0;
      for (let o = 0; o < K; o++) {
        if (o === k) continue;
        let c = 0;
        for (let q = 0; q < K; q++) if (q !== k && q !== o) c += alike[o * K + q]!;
        weight += c;
        for (let i = 0; i < n; i++) mean[i]! += c * F[o * n + i]!;
      }
      // Rebuilt, or hidden, or plain: the others do not know this roof either.
      if (weight < 0.25 * (K - 1) * (K - 2)) continue;
      let [s, len] = [0, 0];
      for (let i = 0; i < n; i++) s += mean[i]!;
      for (let i = 0; i < n; i++) len += (mean[i]! -= s / n) ** 2;
      for (let i = 0; i < n; i++) mean[i]! /= Math.sqrt(len + 1e-9);
      const px = g.sx[k]! + g.lx[k]! * rel;
      const py = g.sy[k]! + g.ly[k]! * rel;
      const dx = Math.round(px / cell);
      const dy = Math.round(py / cell);
      for (let i = 0; i < n; i++) {
        xs[i] = roof.x[i]! + dx;
        ys[i] = roof.y[i]! + dy;
      }
      let [v, x, y] = [-1, 0, 0];
      for (let j = -R; j <= R; j += 2) for (let i = -R; i <= R; i += 2) {
        const c = correlate(mean, frames[k]!.fine, w, h, xs, ys, i, j);
        if (c > v) [v, x, y] = [c, i, j];
      }
      const [bx, by] = [x, y];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const c = correlate(mean, frames[k]!.fine, w, h, xs, ys, bx + i, by + j);
        if (c > v) [v, x, y] = [c, bx + i, by + j];
      }
      tried[index[k]!]!++;
      if (Math.hypot((dx + x) * cell - px, (dy + y) * cell - py) < FOUND) found[index[k]!]!++;
    }
  }
  return Array.from(found, (v, k) => (tried[k]! >= 15 ? v / tried[k]! : 0));
}

// --- The common factor, from shadows ---

type Ground = { gw: number; gh: number; label: Int32Array; known: Float32Array; unknown: Float32Array; free: Uint8Array };

/** Instant of a day at a true solar hour. */
export function atSolarHour(day: string, hour: number, lon: number) {
  const noon = Date.parse(`${day}T12:00:00Z`);
  return new Date(noon + (hour - 12 - lon / 15 - equationOfTime(new Date(noon)) / 60) * 3_600_000);
}

/**
 * For chosen ground cells, the factor at which the scene's shadow reaches them, over the tangent of the sun's height:
 * one walk towards the sun answers for all factors and all sun heights at once.
 */
export function reachOf(heights: Float32Array, w: number, h: number, cells: Int32Array, azimuth: number, reach: number) {
  const out = new Float32Array(cells.length).fill(1e6);
  const ux = Math.sin(azimuth);
  const uy = -Math.cos(azimuth);
  const dx = Int32Array.from({ length: reach + 1 }, (_, i) => Math.round(ux * i));
  const dy = Int32Array.from({ length: reach + 1 }, (_, i) => Math.round(uy * i));
  let top = 0;
  for (let k = 0; k < heights.length; k++) if (heights[k]! > top) top = heights[k]!;
  for (let c = 0; c < cells.length; c++) {
    const x = cells[c]! % w;
    const y = (cells[c]! / w) | 0;
    let best = 1e6;
    for (let i = 1; i <= reach && i < best * top; i++) {
      const px = x + dx[i]!;
      const py = y + dy[i]!;
      if (px < 0 || py < 0 || px >= w || py >= h) break;
      const v = heights[py * w + px]!;
      if (v > 0 && i < best * v) best = i / v;
    }
    out[c] = best;
  }
  return out;
}

/** Ground hidden under roofs and walls that the lean lays over it. */
function hidden(heights: Float32Array, w: number, h: number, lx: number, ly: number) {
  const out = new Uint8Array(w * h);
  const reach = Math.hypot(lx, ly);
  let top = 0;
  for (let k = 0; k < out.length; k++) if (heights[k]! > 0) {
    out[k] = 1;
    top = Math.max(top, heights[k]!);
  }
  for (let i = 1; i <= top * reach + 1; i++) {
    const dx = Math.round((lx / reach) * i);
    const dy = Math.round((ly / reach) * i);
    for (let y = Math.max(0, dy); y < Math.min(h, h + dy); y++) for (let x = Math.max(0, dx); x < Math.min(w, w + dx); x++) {
      if (heights[(y - dy) * w + x - dx]! * reach > i) out[y * w + x] = 1;
    }
  }
  // One more cell around: facades are not sharp in the plate.
  const wide = Uint8Array.from(out);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const k = y * w + x;
    if (!out[k] && (out[k - 1] || out[k + 1] || out[k - w] || out[k + w])) wide[k] = 1;
  }
  return wide;
}

const LOG_FROM = Math.log(2.5);
const LOG_STEP = 0.12;
const BINS = 34;

/** Places tried for the edges of the bins: with one only, moving every height by 3% was enough to change a verdict. */
const PLACINGS = 4;

export type Binned = { mean: Float64Array; error: Float64Array; use: boolean[]; from: number };

/** Best smooth step from dark to bright through binned means: level, jump, place, width. */
export const fitStep = (mean: Float64Array, error: Float64Array, use: boolean[]) => fitSteps([{ mean, error, use, from: LOG_FROM }]);

/** The one step that fits best, on average, the same measures binned in several ways. */
export function fitSteps(all: Binned[]) {
  let flat = 0;
  for (const { mean, error, use } of all) {
    let [s, n] = [0, 0];
    use.forEach((u, i) => u && ((s += mean[i]! / error[i]! ** 2), (n += 1 / error[i]! ** 2)));
    const m = s / Math.max(1e-9, n);
    flat += use.reduce((c, u, i) => c + (u ? 2 * (Math.sqrt(1 + ((mean[i]! - m) / error[i]!) ** 2) - 1) : 0), 0) / all.length;
  }
  const xs = all.map(({ mean, from }) => Array.from({ length: mean.length }, (_, i) => from + (i + 0.5) * LOG_STEP));
  /** Cost and jump of one step on one binning; null where the ground does not brighten. */
  const fitted = ({ mean, error, use }: Binned, x: number[], place: number, width: number) => {
    let [a, b] = [0, 0];
    let w = use.map((u, i) => (u ? 1 / error[i]! ** 2 : 0));
    let cost = 0;
    const t = x.map((v) => 1 / (1 + Math.exp(-(v - place) / width)));
    for (let it = 0; it < 4; it++) {
      let [s0, s1, s2, r0, r1] = [0, 0, 0, 0, 0];
      w.forEach((q, i) => {
        s0 += q;
        s1 += q * t[i]!;
        s2 += q * t[i]! * t[i]!;
        r0 += q * mean[i]!;
        r1 += q * t[i]! * mean[i]!;
      });
      const d = s0 * s2 - s1 * s1;
      if (Math.abs(d) < 1e-9) break;
      b = (r1 * s0 - r0 * s1) / d;
      a = (r0 - b * s1) / s0;
      cost = 0;
      w = use.map((u, i) => {
        if (!u) return 0;
        const z = (mean[i]! - a - b * t[i]!) / error[i]!;
        cost += 2 * (Math.sqrt(1 + z * z) - 1);
        return 1 / error[i]! ** 2 / Math.sqrt(1 + z * z);
      });
    }
    return b > 0 ? { cost, jump: b } : null;
  };
  let best = { cost: Infinity, place: 0, width: 0, jump: 0 };
  const costs: { place: number; cost: number }[] = [];
  const tried: { place: number; width: number; cost: number; jump: number }[] = [];
  for (let place = Math.log(4); place <= Math.log(75); place += 0.02) {
    let here = Infinity;
    for (const width of [0.03, 0.06, 0.1, 0.15, 0.22, 0.32, 0.45]) {
      let [cost, jump] = [0, 0];
      for (let k = 0; k < all.length && cost < Infinity; k++) {
        const one = fitted(all[k]!, xs[k]!, place, width);
        cost += one ? one.cost / all.length : Infinity;
        jump += one ? one.jump / all.length : 0;
      }
      if (cost === Infinity) continue;
      here = Math.min(here, cost);
      tried.push({ place, width, cost, jump });
      if (cost < best.cost) best = { cost, place, width, jump };
    }
    costs.push({ place, cost: here });
  }
  if (!Number.isFinite(best.cost)) return null;
  // Places that fit almost as well give the error.
  const near = costs.filter((c) => c.cost < best.cost + 2);
  const error1 = Math.max(0.01, (near[near.length - 1]!.place - near[0]!.place) / 2);
  // Steps that fit alike share the answer by how well they do: picking one made it leap from a width to the next.
  let [s, place, width, jump] = [0, 0, 0, 0];
  for (const one of tried) {
    if (Math.abs(one.place - best.place) > 0.21) continue;
    const e = Math.exp((best.cost - one.cost) / 2);
    s += e;
    place += e * one.place;
    width += e * Math.log(one.width);
    jump += e * one.jump;
  }
  return { place: place / s, width: Math.exp(width / s), jump: jump / s, gain: flat - best.cost, error: error1 };
}

/** How finely the tallies are kept: every placing of the bins is a sum of these. */
export const FINE_STEP = LOG_STEP / PLACINGS;
export const FINE = BINS * PLACINGS + PLACINGS - 1;

type Tally = { hour: number; azimuth: number; altitude: number; n: Float64Array; sum: Float64Array; sq: Float64Array };
const FAR = 144;

/**
 * Ground brightness of one plate, sorted by the factor at which the shadows reach it and by how near the shadow of a
 * building of unknown height might be. One table for each possible hour of the pass.
 */
function shadowTallies(light: Float32Array, ground: Ground, lx: number, ly: number, day: string, lat: number, lon: number): Tally[] {
  const { gw, gh, known, unknown, free } = ground;
  const both = Float32Array.from(known, (v, k) => Math.max(v, unknown[k]!));
  const cover = hidden(both, gw, gh, lx, ly);
  const w = new Float32Array(gw * gh);
  const lit = new Float32Array(gw * gh);
  const list: number[] = [];
  for (let k = 0; k < w.length; k++) if (free[k] && !cover[k] && !Number.isNaN(light[k]!)) {
    w[k] = 1;
    lit[k] = light[k]!;
    list.push(k);
  }
  const cells = Int32Array.from(list);
  const mw = blur(w, gw, gh, 30);
  const ml = blur(lit, gw, gh, 30);
  const clear = Float32Array.from(cells, (k) => clamp(light[k]! - ml[k]! / Math.max(1e-3, mw[k]!), -1.3, 1.3));
  const out: Tally[] = [];
  for (let hour = 10; hour <= 12.26; hour += 0.25) {
    const sun = sunPosition(atSolarHour(day, hour, lon), lat, lon);
    if (sun.altitude < 0.14) continue;
    const tan = Math.tan(sun.altitude);
    const mine = reachOf(known, gw, gh, cells, sun.azimuth, 110);
    const other = reachOf(unknown, gw, gh, cells, sun.azimuth, 110);
    const n = new Float64Array(FINE * FAR);
    const sum = new Float64Array(FINE * FAR);
    const sq = new Float64Array(FINE * FAR);
    for (let c = 0; c < cells.length; c++) {
      if (mine[c]! > 1e5) continue;
      const b = Math.floor((Math.log(mine[c]! * tan) - LOG_FROM) / FINE_STEP);
      if (b < 0 || b >= FINE) continue;
      const f = clamp(Math.floor((Math.log(other[c]! * tan) - LOG_FROM) / FINE_STEP), 0, FAR - 1) * FINE + b;
      n[f]!++;
      sum[f]! += clear[c]!;
      sq[f]! += clear[c]! ** 2;
    }
    out.push({ hour, azimuth: sun.azimuth, altitude: sun.altitude, n, sum, sq });
  }
  return out;
}

/** The fine tallies gathered into bins whose edges start `k` fine steps on. */
export function binned(n: Float64Array, sum: Float64Array, sq: Float64Array, k: number): Binned {
  const [mean, error, use] = [new Float64Array(BINS), new Float64Array(BINS), new Array<boolean>(BINS)];
  for (let i = 0; i < BINS; i++) {
    let [m, s, q] = [0, 0, 0];
    for (let b = k + i * PLACINGS; b < k + (i + 1) * PLACINGS; b++) {
      m += n[b]!;
      s += sum[b]!;
      q += sq[b]!;
    }
    mean[i] = s / Math.max(1, m);
    error[i] = Math.sqrt(Math.max(1e-3, q / Math.max(1, m) - mean[i]! ** 2) / Math.max(1, m / 12)) + 0.02;
    use[i] = m > 40;
  }
  return { mean, error, use, from: LOG_FROM + k * FINE_STEP };
}

/** Where the ground turns from dark to bright, leaving out what an unmeasured building could shade. */
function shadowStep(tallies: Tally[], guess: number | null): (ShadowStep & { gain: number }) | null {
  let best: (ShadowStep & { gain: number }) | null = null;
  const from = Math.ceil((Math.log(1.4 * (guess ?? 18)) - LOG_FROM) / FINE_STEP);
  for (const t of tallies) {
    const n = new Float64Array(FINE);
    const sum = new Float64Array(FINE);
    const sq = new Float64Array(FINE);
    for (let f = clamp(from, 0, FAR - 1); f < FAR; f++) for (let b = 0; b < FINE; b++) {
      n[b]! += t.n[f * FINE + b]!;
      sum[b]! += t.sum[f * FINE + b]!;
      sq[b]! += t.sq[f * FINE + b]!;
    }
    const fit = fitSteps(Array.from({ length: PLACINGS }, (_, k) => binned(n, sum, sq, k)));
    if (fit && (!best || fit.gain > best.gain)) best = { scale: Math.exp(fit.place), error: fit.error, jump: fit.jump, width: fit.width, hour: t.hour, azimuth: t.azimuth, altitude: t.altitude, gain: fit.gain };
  }
  return best;
}

const ramp = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** How much a plate's shadow edge is worth, from 0 to 1: sharp, marked, and standing out of the noise. */
export const edgeQuality = (s: { width: number; jump: number; gain: number } | null) =>
  !s ? 0 : ramp(0.5 + Math.log(0.1817 / s.width) / 0.4) * ramp(0.5 + Math.log(Math.max(1e-3, s.jump) / 0.3) / 0.55) * ramp(0.5 + Math.log(Math.max(1e-3, s.gain) / 25) / 0.55);

/** Logarithm beyond which two plates say different things; within it they agree less and less. */
const AGREE_REACH = 0.24;

export type Vote = { at: number; agree: number; read: number; shares: number[] };

/**
 * The value most plates agree on. Every one votes with its weight `w` for what is near its own value, the less the farther.
 * `agree` counts the photographs behind the winner and `read` all that can be read, by quality; `shares` is each one's part.
 */
export function agreement(values: { v: number; w: number; quality: number; photo: number }[]): Vote {
  const x = values.map((o) => Math.log(Math.max(1e-6, o.v)));
  const near = (i: number, m: number) => {
    const u = Math.abs(x[i]! - m) / AGREE_REACH;
    return u >= 1 ? 0 : (1 - u * u) ** 2;
  };
  const read = values.reduce((s, o) => s + o.quality, 0);
  let best = { m: 0, weight: 0 };
  for (let m = Math.log(4); m <= Math.log(75); m += 0.005) {
    const weight = values.reduce((s, o, i) => s + o.w * o.quality * near(i, m), 0);
    if (weight > best.weight) best = { m, weight };
  }
  if (!best.weight) return { at: 0, agree: 0, read, shares: values.map(() => 0) };
  const at = Math.exp(values.reduce((s, o, i) => s + o.w * o.quality * near(i, best.m) * x[i]!, 0) / best.weight);
  const shares = values.map((o, i) => o.quality * near(i, best.m));
  // One photograph under two dates is one.
  const photos = new Map<number, number>();
  values.forEach((o, i) => photos.set(o.photo, Math.max(photos.get(o.photo) ?? 0, shares[i]!)));
  return { at, agree: [...photos.values()].reduce((s, v) => s + v, 0), read, shares };
}

/** Whether enough photographs, and enough of those that can be read, say the same. */
export const enoughAgree = (vote: { agree: number; read: number }) => vote.agree >= SHADOWS_NEEDED && vote.agree >= SHADOWS_SHARE * vote.read;

const failure = (input: StereoInput, reason: string): StereoResult => ({ heights: [], plates: input.plates.map((p) => ({ key: p.key, date: p.date, leanX: 0, leanZ: 0, shiftX: 0, shiftZ: 0, found: 0, ratio: null, state: "senza bordo", twin: null, step: null })), scale: null, shadowScale: null, floorScale: null, floorCount: 0, clear: 0, sound: false, placed: false, borrowed: false, agree: 0, scatter: 0, opening: 0, reason });

export type ShadowScale = Vote & { scatter: number; steps: ReturnType<typeof shadowStep>[] };

/** Part in the vote from which a plate is said to be used, or to have an edge at all. */
const COUNTS = 0.25;

/** The common factor of the heights, from where the ground of every plate turns from dark to bright. */
export function shadowScale(input: Omit<StereoInput, "plates"> & { plates: { date: string | null; lum: Float32Array | Uint8Array; seen?: Uint8Array }[] }, heightOf: (index: number) => number | null, g: Geometry, twins: number[], onStep: (text: string, share: number) => void = () => undefined): ShadowScale {
  const { plates, w, h, cell, lat, lon } = input;
  // The scene on cells of one metre, with the roofs told apart and those that were not.
  const gw = Math.floor(w * cell);
  const gh = Math.floor(h * cell);
  const label = new Int32Array(gw * gh);
  const ground: Ground = { gw, gh, label, known: new Float32Array(gw * gh), unknown: new Float32Array(gw * gh), free: new Uint8Array(gw * gh) };
  const one = new Uint8Array(gw * gh);
  input.footprints.forEach((fp, index) => {
    const rings = fp.rings.map((ring) => ring.map((v) => v * cell));
    fillRing(one, { w: gw, h: gh }, rings);
    const xs = rings[0]!.filter((_, i) => i % 2 === 0);
    const ys = rings[0]!.filter((_, i) => i % 2 === 1);
    const height = heightOf(index);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(gh - 1, Math.ceil(Math.max(...ys))); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(gw - 1, Math.ceil(Math.max(...xs))); x++) {
        const k = y * gw + x;
        if (!one[k]) continue;
        one[k] = 0;
        label[k] = index + 1;
        ground.known[k] = height ?? 0;
        ground.unknown[k] = height == null ? 1 : 0;
      }
    }
  });
  const rim = 24;
  for (let y = rim; y < gh - rim; y++) for (let x = rim; x < gw - rim; x++) {
    const k = y * gw + x;
    const c = Math.min(h - 1, Math.floor(y / cell)) * w + Math.min(w - 1, Math.floor(x / cell));
    ground.free[k] = label[k] || input.avoid?.[c] ? 0 : 1;
  }
  const lights = plates.map(({ lum, seen }, i) => {
    const log = new Float32Array(lum.length);
    for (let k = 0; k < log.length; k++) log[k] = Math.log(Math.max(0, lum[k]!) + 4);
    const soft = blur(log, w, h, 0.8 / cell);
    const out = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const px = clamp(Math.round((x + 0.5 + g.sx[i]!) / cell - 0.5), 0, w - 1);
      const py = clamp(Math.round((y + 0.5 + g.sy[i]!) / cell - 0.5), 0, h - 1);
      // Ground another photograph shows was lit by another day's sun.
      out[y * gw + x] = seen && !seen[py * w + px] ? Number.NaN : soft[py * w + px]!;
    }
    return out;
  });
  let guess: number | null = null;
  let steps: (ReturnType<typeof shadowStep>)[] = [];
  let vote: Vote = { at: 0, agree: 0, read: 0, shares: [] };
  const tallies = plates.map((plate, i) => {
    onStep(`Leggo le ombre (${i + 1} di ${plates.length})`, 0.78 + (0.21 * i) / plates.length);
    return plate.date ? shadowTallies(lights[i]!, ground, g.lx[i]!, g.ly[i]!, plate.date, lat, lon) : [];
  });
  for (let round = 0; round < 3; round++) {
    steps = tallies.map((t) => shadowStep(t, guess));
    vote = agreement(steps.map((s, i) => ({ v: s?.scale ?? 1, w: Math.sqrt(Math.max(0, s?.gain ?? 0)) * (twins[i]! >= 0 || twins.includes(i) ? 0.5 : 1), quality: edgeQuality(s), photo: twins[i]! < 0 ? i : twins[i]! })));
    if (vote.at) guess = vote.at;
  }
  const scatter = vote.shares.reduce((most, share, i) => (share >= COUNTS ? Math.max(most, Math.abs(Math.log(steps[i]!.scale / vote.at))) : most), 0);
  return { ...vote, scatter, steps };
}

/** Least share of the square a photograph must fill to be read on its own, and metres left out along the seam. */
export const LEAST_PART = 0.15;
const SEAM = 1.6;

/** Every photograph there is to compare: a plate as it is, or each of the parts it was sewn from. */
function viewsOf(plates: StereoPlate[], all: Frame[], w: number, h: number, cell: number): View[] {
  const out: View[] = [];
  plates.forEach((plate, i) => {
    let parts = plate.parts;
    let seam: string | undefined;
    // The same mosaic under another release is sewn along the same line, even if its record says nothing of it.
    for (let j = 0; j < plates.length && !parts; j++) {
      if (plates[j]!.parts && likeness(all[j]!.fine, all[i]!.fine, w, h, Math.round(20 / cell)) > SAME_PHOTO) {
        parts = { label: plates[j]!.parts!.label, dates: plates[j]!.parts!.dates.map(() => plate.date) };
        seam = plates[j]!.key;
      }
    }
    const whole = { key: plate.key, date: plate.date, lum: plate.lum, plate: i, part: 0, covers: 1 };
    if (!parts) return void out.push(whole);
    const { label, dates } = parts;
    dates.forEach((date, part) => {
      const mine = Float32Array.from(label, (v) => (v === part ? 1 : 0));
      const covers = mine.reduce((s, v) => s + v, 0) / mine.length;
      if (covers < LEAST_PART) return;
      if (covers > 1 - 1e-6) return void out.push({ ...whole, date });
      const soft = blur(mine, w, h, SEAM / cell);
      out.push({ ...whole, date, part, covers, seam, seen: Uint8Array.from(soft, (v) => (v > 0.84 ? 1 : 0)) });
    });
  });
  return out;
}

/**
 * Heights, and where every plate stands. A sewn plate is read as the photographs it holds only if the roofs confirm each of
 * them: split where it should not be, or into pieces too poor to be recognised, it made the heights worse (in Antwerp from
 * 1.9 to 3.3 m). Then the count is made again with that plate whole.
 */
export function stereoHeights(input: StereoInput, onStep: (text: string, share: number) => void = () => undefined): StereoResult {
  let plates = input.plates;
  for (;;) {
    const result = compare({ ...input, plates }, onStep);
    const doubtful = new Set(result.plates.flatMap((row) => (row.part != null && row.found < FOUND_NEEDED ? [row.key] : [])));
    if (!plates.some((plate) => plate.parts && doubtful.has(plate.key))) return result;
    plates = plates.map((plate) => (doubtful.has(plate.key) ? { ...plate, parts: undefined } : plate));
    onStep("Le parti di una ripresa cucita non trovano conferma nei tetti: ricomincio trattandola intera", 0);
  }
}

function compare(input: StereoInput, onStep: (text: string, share: number) => void): StereoResult {
  const { plates, w, h, cell } = input;
  if (plates.length < PLATES_FOR_GROUND) return failure(input, `Servono almeno tre riprese diverse: qui ce ne sono ${plates.length}.`);
  onStep("Preparo le riprese", 0);
  const all: Frame[] = plates.map(({ lum }, i) => {
    onStep(`Preparo le riprese (${i + 1} di ${plates.length})`, (i / plates.length) * 0.15);
    const cw = Math.ceil(w / COARSE);
    const ch = Math.ceil(h / COARSE);
    const small = new Float32Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      let [s, n] = [0, 0];
      for (let j = y * COARSE; j < Math.min(h, (y + 1) * COARSE); j++) for (let q = x * COARSE; q < Math.min(w, (x + 1) * COARSE); q++) {
        s += lum[j * w + q]!;
        n++;
      }
      small[y * cw + x] = s / n;
    }
    return { fine: texture(lum, w, h, 0.4 / cell, 3.6 / cell, 10 / cell), coarse: texture(small, cw, ch, 0.8 / cell / COARSE, 8 / cell / COARSE, 25 / cell / COARSE), edge: edges(lum, w, h, cell) };
  });

  const views = viewsOf(plates, all, w, h, cell);
  const each = views.map((v): Frame => {
    const { fine, coarse, edge } = all[v.plate]!;
    if (!v.seen) return { fine, coarse, edge };
    const cw = Math.ceil(w / COARSE);
    const at = (k: number) => Math.min(h - 1, Math.floor(k / cw) * COARSE + 1) * w + Math.min(w - 1, (k % cw) * COARSE + 1);
    return { fine: fine.map((q, k) => (v.seen![k] ? q : 0)), coarse: coarse.map((q, k) => (v.seen![at(k)] ? q : 0)), edge: edge.map((q, k) => (v.seen![k] ? q : 0)), seen: v.seen };
  });
  const twins = each.map((f, i) => each.findIndex((o, j) => j < i && likeness(o.fine, f.fine, w, h, Math.round(20 / cell), [o.seen, f.seen]) > SAME_PHOTO));
  const own = views.flatMap((_, i) => (twins[i]! < 0 ? [i] : []));
  // Counted by the ground they cover: two halves make one.
  const deep = own.reduce((s, i) => s + views[i]!.covers, 0);
  if (deep < PLATES_FOR_GROUND - 0.25) return failure(input, `Servono almeno tre fotografie diverse: qui ce ne sono ${Math.round(deep)}.`);
  const enough = deep >= PLATES_FOR_HEIGHTS - 0.25;
  const frames = own.map((i) => each[i]!);

  // Roofs large enough to be recognised, and tiles of open ground.
  const edgeCells = MARGIN / cell;
  const built = new Uint8Array(w * h);
  const roofs: Roof[] = [];
  const scratch = new Uint8Array(w * h);
  input.footprints.forEach((fp, index) => {
    fillRing(built, { w, h }, fp.rings);
    const ring = fp.rings[0]!;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]!);
      x1 = Math.max(x1, ring[i]!);
      y0 = Math.min(y0, ring[i + 1]!);
      y1 = Math.max(y1, ring[i + 1]!);
    }
    if (x0 < edgeCells || y0 < edgeCells || x1 > w - edgeCells || y1 > h - edgeCells || Math.max(x1 - x0, y1 - y0) * cell > 170) return;
    fillRing(scratch, { w, h }, fp.rings);
    const cells: number[] = [];
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) if (scratch[y * w + x]) {
      cells.push(y * w + x);
      scratch[y * w + x] = 0;
    }
    const area = cells.length * cell * cell;
    if (area < 90) return;
    const rim = boundarySamples(fp, 1.6 / cell);
    roofs.push({ ...patchOf(cells, w, 500), id: fp.id, area, index, ox: Float32Array.from(rim, (p) => p.x), oy: Float32Array.from(rim, (p) => p.y) });
  });
  if (roofs.length < ROOFS_NEEDED) return failure(input, `Troppo pochi tetti riconoscibili: ${roofs.length}, ne servono ${ROOFS_NEEDED}.`);
  const near = blur(Float32Array.from(built), w, h, 2.2 / cell);
  const tiles: Patch[] = [];
  const side = Math.round(30 / cell);
  for (let y = Math.ceil(edgeCells); y + side < h - edgeCells; y += Math.round(20 / cell)) for (let x = Math.ceil(edgeCells); x + side < w - edgeCells; x += Math.round(20 / cell)) {
    const cells: number[] = [];
    for (let j = y; j < y + side; j++) for (let i = x; i < x + side; i++) if (near[j * w + i]! < 0.01 && !input.avoid?.[j * w + i]) cells.push(j * w + i);
    if (cells.length > side * side * 0.4) tiles.push(patchOf(cells, w, 500));
  }
  const some = thin(roofs, 150);
  const patches: Patch[] = [...some, ...thin(tiles, 110)];

  const pairs: [number, number][] = [];
  for (let i = 0; i < own.length; i++) {
    // Two parts of one plate have no ground in common.
    const others = own.flatMap((v, j) => (j > i && views[v]!.plate !== views[own[i]!]!.plate ? [j] : []));
    others.forEach((j, n) => {
      if (own.length <= 7 || [1, 2, 3, 5].includes(n + 1)) pairs.push([i, j]);
    });
  }
  const moves = pairs.map(([i, j], p) => {
    onStep(`Confronto le riprese a coppie (${p + 1} di ${pairs.length})`, 0.15 + (p / pairs.length) * 0.35);
    const row = new Float64Array(patches.length * 3);
    patches.forEach((patch, q) => row.set(match(frames[i]!, frames[j]!, patch, w, h, cell), q * 3));
    return row;
  });
  const g = untangle(moves, pairs, own.length, some.length, patches.length);
  if (!g) return failure(input, "Le riprese non hanno abbastanza in comune per confrontarle.");

  const read = (edgeWeight: number, rels: number[], text: string, from: number, to: number) => roofs.map((roof, q) => {
    if (q % 20 === 0) onStep(text, from + ((to - from) * q) / roofs.length);
    const by = seers(frames, roof, g, 1, w, h, cell);
    if (by.index.length < 3) return { rel: 1, sure: false, spread: 1 };
    return pick(sweep(by.frames, roof, by.g, w, h, cell, edgeWeight, rels), rels);
  });
  let picks = read(0, REL_ROUGH, "Cerco l'altezza di ogni tetto", 0.5, 0.57);
  onStep("Appoggio i contorni sulle riprese", 0.57);
  settle(frames, roofs, picks, g, w, h, cell, true);
  picks = read(0.15, REL_ROUGH, "Affino le altezze", 0.62, 0.69);
  tighten(frames, roofs, picks, g, w, h, cell);
  picks = read(0.15, REL, "Affino le altezze", 0.7, 0.77);
  const shares = foundShares(frames, roofs, picks, g, w, h, cell);

  // The plates' stretch against each other, read on the ground, taken out of the heights around the middle of the roofs.
  const middle = (p: Patch) => [(quantile([...p.x], 0.5) * cell), (quantile([...p.y], 0.5) * cell)] as const;
  const roofAt = roofs.map(middle);
  const [midX, midY] = [quantile(roofAt.map((c) => c[0]), 0.5), quantile(roofAt.map((c) => c[1]), 0.5)];
  const usual = quantile(picks.filter((p) => p.sure).map((p) => p.rel), 0.5) || 1;
  const streets = own.length < PLATES_FOR_TILT ? [] : streetMoves(frames, built, g, usual, w, h, cell, input.avoid, (i, j) => views[own[i]!]!.plate !== views[own[j]!]!.plate);
  const tilt = groundTilt(streets.map((m) => ({ ...m, x: m.x - midX, y: m.y - midY })), own.length, Math.max(w, h) * cell, g);
  if (tilt) picks.forEach((p, q) => (p.rel = Math.max(REL_FROM, p.rel - tilt.sure * (tilt.x * (roofAt[q]![0] - midX) + tilt.y * (roofAt[q]![1] - midY)))));

  // Everything so far in units of the median building.
  const unit = quantile(picks.filter((p) => p.sure).map((p) => p.rel), 0.5) || 1;
  for (const p of picks) {
    p.rel /= unit;
    p.spread /= unit;
  }
  for (let k = 0; k < own.length; k++) {
    g.lx[k]! *= unit;
    g.ly[k]! *= unit;
  }

  const byIndex = new Map(roofs.map((roof, q) => [roof.index, q]));
  // Back to all photographs: one published twice has one geometry and two dates to try.
  const at = views.map((_, i) => own.indexOf(twins[i]! < 0 ? i : twins[i]!));
  const full: Geometry = { sx: Float64Array.from(at, (k) => g.sx[k]!), sy: Float64Array.from(at, (k) => g.sy[k]!), lx: Float64Array.from(at, (k) => g.lx[k]!), ly: Float64Array.from(at, (k) => g.ly[k]!) };
  const shade = shadowScale({ ...input, plates: views }, (index) => {
    const q = byIndex.get(index);
    return q != null && picks[q]!.sure ? picks[q]!.rel : null;
  }, full, twins, onStep);
  const photos = new Set(shade.shares.flatMap((share, i) => (share >= COUNTS ? [at[i]!] : []))).size;
  const legible = shade.steps.filter((s) => edgeQuality(s) >= 0.5).length;
  const fromShadows = enoughAgree(shade) ? shade.at / SHADOW_SHORTFALL : null;
  const told = roofs.flatMap((roof, q) => {
    const storeys = input.footprints[roof.index]!.storeys ?? 0;
    return storeys >= 2 && picks[q]!.sure && picks[q]!.rel > 0.2 ? [storeysHeight(storeys) / picks[q]!.rel] : [];
  });
  const fromFloors = told.length >= FLOORS_NEEDED ? quantile(told, 0.5) : null;
  const scale = fromShadows != null && fromFloors != null ? Math.sqrt(fromShadows * fromFloors) : (fromShadows ?? fromFloors);
  const doubted = contradicted(shade.agree, fromShadows, fromFloors);
  const clear = picks.filter((p) => p.sure).length / picks.length;
  let opening = 0;
  for (let a = 0; a < own.length; a++) for (let b = a + 1; b < own.length; b++) opening = Math.max(opening, Math.hypot(g.lx[a]! - g.lx[b]!, g.ly[a]! - g.ly[b]!));
  // The lean is only ever used times a height. With nothing to give the metre, the heights in use put the roofs where they show.
  const inUse = scale != null ? [] : roofs.flatMap((roof, q) => {
    const now = input.footprints[roof.index]!.now ?? 0;
    return now > 0 && picks[q]!.sure && picks[q]!.rel > 0.2 ? [now / picks[q]!.rel] : [];
  });
  const borrowed = inUse.length >= FLOORS_NEEDED;
  const metre = scale ?? (borrowed ? quantile(inUse, 0.5) : 1);
  onStep("Fatto", 1);
  const percent = (v: number) => `${(v * 100).toFixed(0)}%`;
  return {
    heights: roofs.map((roof, q) => {
      const { rel, spread } = withStoreys(picks[q]!.rel, picks[q]!.spread, input.footprints[roof.index]!.storeys, fromFloors);
      return { id: roof.id, h: rel * metre, spread: spread * metre, sure: picks[q]!.sure };
    }),
    plates: views.map((plate, i) => {
      const s = shade.steps[i] ?? null;
      const ratio = s && shade.at ? s.scale / shade.at : null;
      const state: StereoPlateRead["state"] = !plate.date ? "senza data" : edgeQuality(s) < COUNTS ? "senza bordo" : shade.shares[i]! >= COUNTS ? "usata" : ratio! < 1 ? "lunga" : ratio! < WRONG_DATE ? "discorde" : "data";
      const twin = twins[i]! >= 0 ? twins[i]! : twins.indexOf(i);
      return { key: plate.key, date: plate.date, ...(plate.seen ? { part: plate.part, covers: plate.covers, seam: plate.seam } : {}), leanX: full.lx[i]! / metre, leanZ: full.ly[i]! / metre, shiftX: full.sx[i]!, shiftZ: full.sy[i]!, found: shares[at[i]!]!, ratio, state, twin: twin >= 0 ? views[twin]!.key : null, step: s && { scale: s.scale, error: s.error, jump: s.jump, width: s.width, hour: s.hour, azimuth: s.azimuth, altitude: s.altitude } };
    }),
    scale,
    shadowScale: fromShadows,
    floorScale: fromFloors,
    floorCount: told.length,
    clear,
    // Storeys alone never do: how tall a storey is changes from town to town.
    sound: enough && fromShadows != null && !doubted && clear >= CLEAR_NEEDED,
    placed: (scale != null || borrowed) && clear >= CLEAR_NEEDED,
    borrowed,
    agree: photos,
    scatter: shade.scatter,
    opening: opening / metre,
    ...(tilt ? { tilt: { x: (tilt.x / unit) * metre * w * cell, y: (tilt.y / unit) * metre * h * cell, sure: tilt.sure } } : {}),
    reason:
      clear < CLEAR_NEEDED
        ? `Solo il ${percent(clear)} dei tetti ha un'altezza netta, sotto il ${percent(CLEAR_NEEDED)}: qui gli edifici sono troppo a gradoni, o le riprese guardano tutte dallo stesso lato.`
        : !enough
          ? `Ci sono solo tre fotografie diverse: bastano per rimettere a posto il suolo, non per misurare le altezze.`
        : fromShadows == null
          ? `${legible < 3 ? `${legible === 0 ? "Nessuna ripresa ha" : legible === 1 ? "Una sola ripresa ha" : "Solo due riprese hanno"} ombre che finiscono per terra` : "Le ombre delle riprese non sono d'accordo fra loro"}: le proporzioni fra gli edifici sono buone, la misura in metri no.`
          : doubted
            ? `Le ombre danno un edificio mediano di ${fromShadows.toFixed(0)} m, i piani sulla mappa di ${fromFloors!.toFixed(0)}, e le fotografie che concordano sulle ombre sono troppo poche, o concordano solo in parte: non si può dire chi sbaglia, e le altezze non sono affidabili.`
            : null,
  };
}
