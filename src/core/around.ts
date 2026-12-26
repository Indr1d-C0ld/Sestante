import { aboveLevels } from "./storeys.ts";
import { fromNeighbours, NEIGHBOUR_REACH, settle, TO_MID_ROOF, type Known } from "./neighbours.ts";

/** A square of land wider than the field, seen from it: heights on an even grid, a picture over it. */
type Land = { size: number; span: number; heights: Float32Array };
type Ground = (x: number, z: number) => number;

/** The grid's lines, the ones nearest the inner rim moved onto it. */
export function farLines({ size, span }: Pick<Land, "size" | "span">, rim: number) {
  const step = span / (size - 1);
  const lines = Array.from({ length: size }, (_, i) => -span / 2 + i * step);
  const k = Math.round((span / 2 - rim) / step);
  if (k > 0 && k < (size - 1) / 2) {
    lines[k] = -rim;
    lines[size - 1 - k] = rim;
  }
  return lines;
}

/**
 * Two elevation models disagree by metres where they meet. The outer one is brought to the inner one's height along the
 * rim, and goes back to its own over the given distance.
 */
export function joinLand(land: Land, inner: Ground, rim: number, fade: number) {
  const raw = landSampler(land);
  const before = land.heights.slice();
  const lines = farLines(land, 0);
  land.heights = before.map((h, k) => {
    const x = lines[k % land.size]!;
    const z = lines[Math.floor(k / land.size)]!;
    const rx = Math.max(-rim, Math.min(rim, x));
    const rz = Math.max(-rim, Math.min(rim, z));
    const share = Math.max(0, 1 - Math.hypot(x - rx, z - rz) / fade);
    return share ? h + (inner(rx, rz) - raw(rx, rz)) * share : h;
  });
}

export function landSampler({ size, span, heights }: Land): Ground {
  const step = span / (size - 1);
  return (x, z) => {
    const gx = Math.max(0, Math.min(size - 1.001, (x + span / 2) / step));
    const gz = Math.max(0, Math.min(size - 1.001, (z + span / 2) / step));
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const tx = gx - i;
    const tz = gz - j;
    const k = j * size + i;
    return heights[k]! * (1 - tx) * (1 - tz) + heights[k + 1]! * tx * (1 - tz) + heights[k + size]! * (1 - tx) * tz + heights[k + size + 1]! * tx * tz;
  };
}

export type Outline = { x: number; z: number; area: number; tags: Record<string, string>; said: number; kind: number };

/** Metres the map gives a building, from its height or its storeys. NaN when it says neither. */
export function saidHeight(tags: Record<string, string>, metres: (text: string | undefined) => number) {
  const height = metres(tags.height);
  if (height > 0) return height;
  const levels = Number.parseFloat(tags["building:levels"] ?? "");
  return levels > 0 ? levels * 3.2 + aboveLevels(levels, tags["roof:shape"]) : Number.NaN;
}

/**
 * Heights for the city around: the map's where it has one, else half way between the usual for the type and what the
 * buildings nearby say. Contact is not worked out for so many: a middling one stands for all.
 */
export function aroundHeights(rows: Outline[], measured: Known[]): (row: Outline) => number {
  const contact = 0.4;
  const cells = new Map<string, Known[]>();
  const cell = (v: number) => Math.floor(v / NEIGHBOUR_REACH);
  const put = (row: Known) => {
    const key = `${cell(row.x)},${cell(row.z)}`;
    const list = cells.get(key);
    if (list) list.push(row);
    else cells.set(key, [row]);
  };
  for (const row of measured) put(row);
  for (const row of rows) if (row.said > 0) put({ x: row.x, z: row.z, area: row.area, contact, h: Math.max(2, row.said - TO_MID_ROOF) });
  return (row) => {
    if (row.said > 0) return row.said;
    const near: Known[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const known of cells.get(`${cell(row.x) + i},${cell(row.z) + j}`) ?? []) near.push(known);
    return settle(Math.max(2, row.kind - TO_MID_ROOF), fromNeighbours({ ...row, contact }, near)) + TO_MID_ROOF;
  };
}
