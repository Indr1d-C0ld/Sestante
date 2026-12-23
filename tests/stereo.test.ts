import assert from "node:assert/strict";
import { test } from "node:test";
import { sunPosition } from "../src/core/solar.ts";
import { fillRing } from "../src/vision/analyze.ts";
import { atSolarHour, blur, consensus, fitStep, reachOf, likeness, SHADOW_SHORTFALL, stereoHeights, storeysHeight, withStoreys, type StereoInput } from "../src/vision/stereo.ts";

const LAT = 45;
const LON = 5;
const SIDE = 352;
const CELL = 0.5;
const N = SIDE / CELL;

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
function speckle(seed: number, w: number, h: number) {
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

const HOUSES = town();
const GROUND = speckle(3, N, N);
const ROOFS = speckle(5, N, N);

/** The town as a satellite of that lean and that day's sun would photograph it. */
function photograph(lean: [number, number], shift: [number, number], day: string, hour: number, seed: number) {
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

const SHOTS: { lean: [number, number]; shift: [number, number]; day: string; hour: number }[] = [
  { lean: [0.3, 0.1], shift: [0.8, -0.5], day: "2023-05-10", hour: 11 },
  { lean: [-0.25, 0.2], shift: [-1.1, 0.4], day: "2022-06-21", hour: 10.75 },
  { lean: [0.05, -0.35], shift: [0.3, 1.2], day: "2021-04-14", hour: 11.25 },
  { lean: [-0.1, -0.1], shift: [-0.4, -0.9], day: "2020-08-20", hour: 11 },
];

const footprints = HOUSES.map((h) => ({ id: h.id, rings: [[h.x, h.z, h.x + h.w, h.z, h.x + h.w, h.z + h.d, h.x, h.z + h.d].map((v) => v / CELL)] }));
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!;

let made: ReturnType<typeof stereoHeights> | null = null;
/** Four photographs, and the first again under a winter date. */
function measured() {
  if (made) return made;
  const plates: StereoInput["plates"] = SHOTS.map((s, i) => ({ key: `r${i}`, date: s.day, lum: photograph(s.lean, s.shift, s.day, s.hour, 20 + i) }));
  plates.push({ key: "doppia", date: "2019-12-20", lum: Uint8Array.from(plates[0]!.lum, (v, k) => Math.min(255, v + (k % 3))) });
  made = stereoHeights({ plates, w: N, h: N, cell: CELL, lat: LAT, lon: LON, footprints });
  return made;
}

test("le altezze di una città inventata tornano, in metri, da quattro riprese", () => {
  const found = measured();
  assert.equal(found.reason, null);
  assert.ok(found.sound);
  assert.ok(found.clear > 0.9, `tetti netti ${found.clear}`);
  const truth = new Map(HOUSES.map((h) => [h.id, h.h]));
  const rows = found.heights.filter((r) => r.sure).map((r) => ({ got: r.h, want: truth.get(r.id)! }));
  // Flat blocks have no eaves below their middle: here the shadows are complete and the usual allowance is one-sided.
  const errors = rows.map((r) => Math.abs(r.got * SHADOW_SHORTFALL - r.want));
  assert.ok(middle(errors) < 1.2, `errore tipico ${middle(errors).toFixed(2)} m`);
  const ratio = middle(rows.map((r) => (r.got * SHADOW_SHORTFALL) / r.want));
  assert.ok(Math.abs(ratio - 1) < 0.1, `scala ${ratio.toFixed(3)}`);
});

test("l'inclinazione assoluta di ogni ripresa si trova senza rilievo", () => {
  const found = measured();
  SHOTS.forEach((shot, i) => {
    const row = found.plates[i]!;
    const off = Math.hypot(row.leanX / SHADOW_SHORTFALL - shot.lean[0], row.leanZ / SHADOW_SHORTFALL - shot.lean[1]);
    assert.ok(off < 0.08, `ripresa ${i}: ${row.leanX.toFixed(2)}, ${row.leanZ.toFixed(2)} contro ${shot.lean}`);
    assert.ok(Math.hypot(row.shiftX - shot.shift[0], row.shiftZ - shot.shift[1]) < 1.2, `scarto a terra della ripresa ${i}`);
  });
});

test("una fotografia pubblicata con due date è riconosciuta, e le ombre dicono quale è sbagliata", () => {
  const found = measured();
  const [first, again] = [found.plates[0]!, found.plates[4]!];
  assert.equal(again.twin, "r0");
  assert.equal(first.twin, "doppia");
  assert.equal(first.state, "usata");
  assert.notEqual(again.state, "usata");
  assert.ok(found.agree >= 3, `${found.agree}`);
  assert.ok(found.plates.slice(1, 4).every((row) => row.twin === null));
});

test("con meno di quattro fotografie diverse si rifiuta e dice perché", () => {
  const lum = new Uint8Array(100 * 100).fill(90);
  const plates = [0, 1, 2].map((i) => ({ key: `r${i}`, date: "2022-05-01", lum }));
  const found = stereoHeights({ plates, w: 100, h: 100, cell: 0.5, lat: LAT, lon: LON, footprints: [] });
  assert.equal(found.sound, false);
  assert.equal(found.scale, null);
  assert.match(found.reason!, /quattro/);
});

test("la distanza dall'ombra è quella del muro più vicino in proporzione alla sua altezza", () => {
  const heights = new Float32Array(60 * 60);
  for (let x = 0; x < 60; x++) {
    heights[40 * 60 + x] = 5;
    heights[50 * 60 + x] = 20;
  }
  // Sun due south, which is down the grid: the low wall is 10 cells away, the tall one 20.
  const [near] = reachOf(heights, 60, 60, Int32Array.of(30 * 60 + 30), Math.PI, 40);
  assert.ok(Math.abs(near! - 1) < 1e-6, `${near}`);
  const [none] = reachOf(heights, 60, 60, Int32Array.of(30 * 60 + 30), 0, 40);
  assert.equal(none, 1e6);
});

test("il gradino fra buio e luce si trova anche con una classe rovinata", () => {
  const n = 34;
  const at = (i: number) => Math.log(2.5) + (i + 0.5) * 0.12;
  const place = Math.log(17);
  const mean = Float64Array.from({ length: n }, (_, i) => -0.5 + 1 / (1 + Math.exp(-(at(i) - place) / 0.06)));
  mean[8] = 1.5;
  const step = fitStep(mean, new Float64Array(n).fill(0.05), new Array<boolean>(n).fill(true))!;
  assert.ok(Math.abs(Math.exp(step.place) - 17) < 0.8, `${Math.exp(step.place)}`);
  assert.ok(Math.abs(step.jump - 1) < 0.15);
});

test("la maggioranza delle riprese decide la misura, una data sbagliata resta fuori", () => {
  const vote = consensus([15, 15.6, 14.8, 26].map((v) => ({ v, w: 1 })));
  assert.deepEqual(vote.members, [0, 1, 2]);
  assert.ok(Math.abs(vote.at - 15.13) < 0.1);
});

test("coi piani sulla mappa vale la media delle due letture, e il disaccordo allarga il margine", () => {
  const unit = 16;
  const told = storeysHeight(4) / unit;
  assert.deepEqual(withStoreys(0.7, 0.1, null, unit), { rel: 0.7, spread: 0.1 });
  assert.deepEqual(withStoreys(0.7, 0.1, 4, null), { rel: 0.7, spread: 0.1 });
  const both = withStoreys(0.7, 0.05, 4, unit);
  assert.ok(both.rel > 0.7 && both.rel < told);
  assert.ok(Math.abs(both.spread - (told - 0.7) / 2) < 1e-9);
  // Agreeing readings leave the plates' own spread.
  assert.ok(Math.abs(withStoreys(told, 0.05, 4, unit).spread - 0.05) < 1e-9);
});

test("due foto diverse dello stesso posto non passano per la stessa", () => {
  const byte = (a: Float32Array) => Int8Array.from(a, (v) => Math.max(-127, Math.min(127, v)));
  const a = byte(speckle(1, 300, 300));
  const b = byte(speckle(2, 300, 300));
  // The same photograph, sewn to another one over a third of the box.
  const sewn = Int8Array.from(a, (v, k) => (k % 300 < 100 ? b[k]! : v));
  assert.ok(likeness(a, a, 300, 300, 40) > 0.99);
  assert.ok(likeness(a, b, 300, 300, 40) < 0.2);
  assert.ok(likeness(a, sewn, 300, 300, 40) > 0.99);
});
