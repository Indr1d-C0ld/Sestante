import { sunPosition } from "../src/core/solar.ts";
import type { Footprint } from "../src/vision/analyze.ts";

export const SIZE = 700;
export const MPP = 0.5;
export const LAT = 41.89;
export const LON = 12.49;
export const DAY = "2022-11-27";
export const SUN = sunPosition(new Date(Date.parse(`${DAY}T10:15:00Z`) - (LON / 15) * 3_600_000), LAT, LON);
/** Metres of displacement per metre of height: the satellite looks from the north-west, bodies fall south-east. */
export const LEAN = { x: 0.32, z: 0.16 };

export type Box = { x: number; y: number; w: number; d: number; h: number };
export const BOXES: Box[] = [
  { x: 120, y: 160, w: 70, d: 50, h: 12 },
  { x: 420, y: 150, w: 60, d: 80, h: 20 },
  { x: 180, y: 480, w: 90, d: 60, h: 9 },
  { x: 520, y: 500, w: 50, d: 50, h: 24 },
  { x: 330, y: 330, w: 40, d: 70, h: 15 },
];
export const TREES = [
  { x: 300, y: 250, r: 4, h: 14 },
  { x: 430, y: 600, r: 4, h: 12 },
  { x: 90, y: 620, r: 5, h: 16 },
];

/** What a leaning satellite photographs: shadows lie on the ground, walls and roofs are carried along the lean. */
export function leaning(lean = LEAN, sun = SUN) {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  const put = (x: number, y: number, r: number, g: number, b: number) => {
    const i = Math.round(x);
    const j = Math.round(y);
    if (i >= 0 && j >= 0 && i < SIZE && j < SIZE) rgba.set([r, g, b, 255], (j * SIZE + i) * 4);
  };
  for (let k = 0; k < SIZE * SIZE; k++) {
    const noise = ((k * 2654435761) >>> 24) % 14;
    rgba.set([150 + noise, 145 + noise, 135 + noise, 255], k * 4);
  }
  const sx = Math.sin(sun.azimuth + Math.PI);
  const sy = -Math.cos(sun.azimuth + Math.PI);
  const cot = 1 / Math.tan(sun.altitude);
  const disc = (r: number, each: (i: number, j: number) => void) => {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) each(i, j);
  };
  for (const b of BOXES) for (let s = 0; s <= (b.h * cot) / MPP; s++) for (let j = 0; j < b.d; j++) for (let i = 0; i < b.w; i++) put(b.x + i + sx * s, b.y + j + sy * s, 42, 46, 58);
  for (const t of TREES) for (let s = 0; s <= (t.h * cot) / MPP; s++) disc(t.r / MPP, (i, j) => put(t.x + i + sx * s, t.y + j + sy * s, 42, 46, 58));
  for (const b of BOXES) {
    for (let up = 0; up <= b.h; up += 0.5) {
      const roof = up + 0.5 > b.h;
      for (let j = 0; j < b.d; j++) for (let i = 0; i < b.w; i++) put(b.x + i + (lean.x * up) / MPP, b.y + j + (lean.z * up) / MPP, roof ? 190 : 205, roof ? 110 : 200, roof ? 90 : 190);
    }
  }
  for (const t of TREES) {
    disc(t.r / MPP, (i, j) => {
      const v = 20 + (Math.abs((i * 7 + j * 13) % 11) * 4);
      put(t.x + i + (lean.x * 0.65 * t.h) / MPP, t.y + j + (lean.z * 0.65 * t.h) / MPP, 40 + v * 0.4, 90 + v, 34 + v * 0.3);
    });
  }
  return rgba;
}

export const ringOf = (b: Box) => [b.x, b.y, b.x + b.w, b.y, b.x + b.w, b.y + b.d, b.x, b.y + b.d];
export const footprints: Footprint[] = BOXES.map((b, i) => ({ id: `b${i}`, rings: [ringOf(b)] }));
