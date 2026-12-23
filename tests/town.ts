import { sunPosition } from "../src/core/solar.ts";
import { fillRing } from "../src/vision/analyze.ts";
import { atSolarHour, blur, stereoHeights } from "../src/vision/stereo.ts";

export const LAT = 45;
export const LON = 5;
const SIDE = 352;
export const CELL = 0.5;
export const N = SIDE / CELL;

function generator(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uneven speckle, a few cells wide: what roofs and streets look like to the matcher. */
export function speckle(seed: number, w: number, h: number) {
  const next = generator(seed);
  const raw = Float32Array.from({ length: w * h }, () => next() - 0.5);
  const soft = blur(raw, w, h, 1.6);
  for (let k = 0; k < soft.length; k++) soft[k] = soft[k]! * 260;
  return soft;
}

/** Blocks of houses on a grid of streets, heights from 6 to 24 m. */
function town() {
  const next = generator(11);
  const houses: { id: string; x: number; z: number; w: number; d: number; h: number }[] = [];
  for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) {
    const w = 14 + next() * 10;
    const d = 14 + next() * 10;
    houses.push({ id: `casa-${j}-${i}`, x: 24 + i * 44 + next() * 6, z: 24 + j * 44 + next() * 6, w, d, h: 6 + next() * 18 });
  }
  return houses;
}

export const HOUSES = town();
const GROUND = speckle(3, N, N);
const ROOFS = speckle(5, N, N);

/** The town as a satellite of that lean and that day's sun would photograph it. */
export function photograph(lean: [number, number], shift: [number, number], day: string, hour: number, seed: number) {
  const sun = sunPosition(atSolarHour(day, hour, LON), LAT, LON);
  const step: [number, number] = [-Math.sin(sun.azimuth) / Math.tan(sun.altitude), Math.cos(sun.azimuth) / Math.tan(sun.altitude)];
  const dark = new Uint8Array(N * N);
  // Half of what lies on the ground was not there on the other days: cars, stalls, leaves.
  const own = speckle(seed * 31, N, N);
  const out = Float32Array.from(GROUND, (v, k) => 120 + 0.7 * v + 0.7 * own[k]!);
  const ring = (h: (typeof HOUSES)[number], dx: number, dz: number) => [h.x + dx, h.z + dz, h.x + h.w + dx, h.z + dz, h.x + h.w + dx, h.z + h.d + dz, h.x + dx, h.z + h.d + dz].map((v) => v / CELL);
  for (const h of HOUSES) for (let t = 0; t <= h.h; t += 0.4) fillRing(dark, { w: N, h: N }, [ring(h, step[0] * t + shift[0], step[1] * t + shift[1])]);
  for (let k = 0; k < out.length; k++) if (dark[k]) out[k] = out[k]! * 0.42;
  const cover = new Uint8Array(N * N);
  for (const h of [...HOUSES].sort((a, b) => a.h - b.h)) {
    // Walls first, then the roof over them.
    cover.fill(0);
    for (let t = 0; t < h.h; t += 0.4) fillRing(cover, { w: N, h: N }, [ring(h, lean[0] * t + shift[0], lean[1] * t + shift[1])]);
    for (let k = 0; k < out.length; k++) if (cover[k]) out[k] = 95;
    cover.fill(0);
    const [dx, dz] = [lean[0] * h.h + shift[0], lean[1] * h.h + shift[1]];
    fillRing(cover, { w: N, h: N }, [ring(h, dx, dz)]);
    const tone = 135 + (h.w * 7) % 30;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (!cover[y * N + x]) continue;
      const [sx, sy] = [Math.round(x - dx / CELL), Math.round(y - dz / CELL)];
      out[y * N + x] = tone + (ROOFS[Math.max(0, Math.min(N - 1, sy)) * N + Math.max(0, Math.min(N - 1, sx))] ?? 0);
    }
  }
  const next = generator(seed);
  return Uint8Array.from(out, (v) => Math.max(0, Math.min(255, v + (next() - 0.5) * 14)));
}

export const SHOTS: { lean: [number, number]; shift: [number, number]; day: string; hour: number }[] = [
  { lean: [0.3, 0.1], shift: [0.8, -0.5], day: "2023-05-10", hour: 11 },
  { lean: [-0.25, 0.2], shift: [-1.1, 0.4], day: "2022-06-21", hour: 10.75 },
  { lean: [0.05, -0.35], shift: [0.3, 1.2], day: "2021-04-14", hour: 11.25 },
  { lean: [-0.1, -0.1], shift: [-0.4, -0.9], day: "2020-08-20", hour: 11 },
];

export const footprints = HOUSES.map((h) => ({ id: h.id, rings: [[h.x, h.z, h.x + h.w, h.z, h.x + h.w, h.z + h.d, h.x, h.z + h.d].map((v) => v / CELL)] }));
export const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!;

/** The town measured from its four photographs and a fifth plate, sewn down the middle. */
export function withSewn(lum: Uint8Array, dates: (string | null)[]) {
  const label = Uint8Array.from({ length: N * N }, (_, k) => (k % N < N / 2 ? 0 : 1));
  const plates = SHOTS.map((s, i) => ({ key: `r${i}`, date: s.day, lum: photograph(s.lean, s.shift, s.day, s.hour, 20 + i) }));
  return stereoHeights({ plates: [...plates, { key: "cucita", date: dates[0]!, lum, parts: { label, dates } }], w: N, h: N, cell: CELL, lat: LAT, lon: LON, footprints });
}
