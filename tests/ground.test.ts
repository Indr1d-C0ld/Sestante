import assert from "node:assert/strict";
import { test } from "node:test";
import { moveMarks } from "../src/core/move.ts";
import { leanOf, plateKey, poseFor, type Expedition, type FieldSpec, type PlatePose, type PlateRef } from "../src/core/types.ts";
import { analyzePlate, type AnalysisInput } from "../src/vision/analyze.ts";
import { firmLean, leanFromSurface, usualRoof } from "../src/vision/lean.ts";
import { BOXES, DAY, footprints, LAT, LEAN, leaning, LON, MPP, ringOf, SIZE, TREES } from "./square.ts";

const input = (lean: AnalysisInput["lean"]): AnalysisInput => ({
  rgba: leaning(),
  width: SIZE,
  height: SIZE,
  mpp: MPP,
  lat: LAT,
  lon: LON,
  captureDate: DAY,
  footprints,
  roads: [],
  water: [],
  osmTrees: [],
  register: false,
  lean,
});
const posed = analyzePlate(input({ x: LEAN.x / MPP, y: LEAN.z / MPP, bodies: BOXES.map((b, i) => ({ rings: [ringOf(b)], h: b.h, owner: i })) }));

test("su una ripresa inclinata gli alberi tornano al loro piede", () => {
  const off = (result: typeof posed, t: (typeof TREES)[number]) => Math.min(...result.trees.map((row) => Math.hypot(row.x - t.x * MPP, row.y - t.y * MPP)));
  const upright = analyzePlate(input(null));
  for (const t of TREES) {
    assert.ok(off(posed, t) < 1.6, `albero a ${t.x},${t.y}: ${off(posed, t).toFixed(1)} m`);
    assert.ok(off(upright, t) > off(posed, t) + 0.8, `senza inclinazione ${off(upright, t).toFixed(1)} m, con ${off(posed, t).toFixed(1)} m`);
  }
  for (const t of TREES) {
    const near = posed.trees.find((row) => Math.hypot(row.x - t.x * MPP, row.y - t.y * MPP) < 1.6)!;
    assert.ok(Math.abs(near.h - t.h) / t.h < 0.4, `altezza vera ${t.h}, letta ${near.h.toFixed(1)}`);
  }
});

test("le altezze dall'ombra restano giuste quando l'edificio copre parte del suolo", () => {
  let read = 0;
  BOXES.forEach((b, i) => {
    const h = posed.heights[`b${i}`]?.h;
    if (h == null) return;
    read++;
    assert.ok(Math.abs(h - b.h) / b.h < 0.3, `edificio ${i}: ${b.h} m, letti ${h.toFixed(1)} m`);
  });
  assert.ok(read >= 3, `solo ${read} letti`);
});

test("il suolo coperto da un edificio inclinato si ricostruisce, quello scoperto non si tocca", () => {
  const b = BOXES[3]!;
  const at = (x: number, y: number) => [...posed.hidden!.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4)];
  // East of the wall, inside the 7.7 m its image covers.
  const [r, g, , a] = at(b.x + b.w + 6, b.y + 30);
  assert.equal(a, 255);
  assert.ok(r! - g! < 25 && r! > 110, `colore ${r} ${g}`);
  assert.equal(at(b.x + b.w + 40, b.y + 30)[3], 0, "oltre l'immagine dell'edificio");
  assert.equal(at(b.x - 8, b.y + 20)[3], 0, "dal lato che il satellite vede");
  assert.ok(posed.stats.hiddenGround! > 500);
});

test("il colore del tetto si prende dove il satellite l'ha visto", () => {
  BOXES.forEach((_, i) => {
    const tone = posed.roofTones[`b${i}`];
    assert.ok(tone, `tetto ${i} senza colore`);
    assert.ok(tone[0]! > tone[1]! * 1.3, `tetto ${i}: ${tone}`);
  });
});

test("il rilievo separa lo scarto a terra dall'inclinazione, e dice quando non è sicuro", () => {
  const n = 420;
  const heights = new Float32Array(n * n);
  const lum = new Float32Array(n * n).fill(0.3);
  const blocks: [number, number, number, number][] = [];
  for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) blocks.push([20 + i * 66 + ((j * 7) % 11), 20 + j * 66 + ((i * 5) % 13), 24 + ((i * 3 + j) % 9), 8 + ((i * 7 + j * 11) % 23)]);
  for (const [x0, y0, size, h] of blocks) for (let j = y0; j < y0 + size; j++) for (let i = x0; i < x0 + size; i++) heights[j * n + i] = h;
  for (const [x0, y0, size, h] of blocks) {
    const x = Math.round(x0 + 3 + 0.2 * h);
    const y = Math.round(y0 - 2 + 0.1 * h);
    for (let j = y; j < y + size; j++) for (let i = x; i < x + size; i++) if (i < n && j < n) lum[j * n + i] = 0.8;
  }
  const found = leanFromSurface(lum, { heights, cols: n, rows: n, cell: 1 })!;
  assert.ok(Math.hypot(found.shiftX - 3, found.shiftZ + 2) <= 0.8, `${found.shiftX} ${found.shiftZ}`);
  assert.ok(Math.abs(found.x - 0.2) <= 0.03 && Math.abs(found.z - 0.1) <= 0.03, `${found.x} ${found.z}`);
  assert.ok(firmLean(found), `metà ${found.split}`);
  // Noise has edges of its own: nothing there may move the ground.
  const noise = Float32Array.from(lum, (_, k) => (((k * 2654435761) >>> 20) % 97) / 97);
  assert.equal(firmLean(leanFromSurface(noise, { heights, cols: n, rows: n, cell: 1 })!), false);
});

test("la stessa fotografia sotto un'altra data di pubblicazione ha la stessa posa", () => {
  const shot = { date: "2020-05-01", sensor: "WV03" } as unknown as Extract<PlateRef, { kind: "wayback" }>["capture"];
  const a: PlateRef = { kind: "wayback", release: 1, published: "", capture: shot };
  const b: PlateRef = { ...a, release: 2 };
  const c: PlateRef = { ...a, release: 3, capture: null };
  const pose: PlatePose = { x: 3, z: -2, leanX: 0.2, leanZ: 0.1, source: "parallasse", detail: "", at: "", shot: "2020-05-01|WV03" };
  const spec = { poses: { [plateKey(a)]: pose } } as unknown as FieldSpec;
  assert.equal(poseFor(spec, a), pose);
  assert.equal(poseFor(spec, b), pose);
  assert.equal(poseFor(spec, c), null);
  assert.deepEqual(leanOf({ spec }, b), { x: 0.2, z: 0.1, from: 0, pieces: [] });
  assert.deepEqual(leanOf({ spec, lean: { x: 0.5, z: 0, source: "a mano", detail: "", plate: plateKey(b), at: "", from: 9 } }, b), { x: 0.5, z: 0, from: 9, pieces: [] });
  assert.deepEqual(leanOf({ spec }, c), { x: 0, z: 0, from: 0, pieces: [] });
});

test("i segni seguono la foto, e tornano dov'erano", () => {
  const e = {
    pins: [{ id: "a", x: 1, y: 5, z: 2 }, { id: "punto", x: 9, y: 0, z: 9 }],
    sheet: { strokes: [{ pts: [0, 0, 10, 20] }], labels: [{ x: 4, z: 5, text: "t" }] },
    track: [1, 2, 3, 4],
    hypotheses: [{ ring: [0, 0, 1, 0, 1, 1] }],
    overlays: [{ points: [{ x: 1, z: 1 }], transform: [1, 0, 7, 0, 1, 8] }],
    placement: { x: 1, y: 2, z: 3 },
    figures: [{ x: 3, z: 3 }],
    routes: [{ points: [{ x: 0, z: 0 }] }],
  } as unknown as Expedition;
  const by = (x: number, z: number) => () => ({ x, z });
  const moved = moveMarks(e, by(2.5, -4));
  assert.deepEqual(moved.pins.map((p) => [p.x, p.y, p.z]), [[3.5, 5, -2], [9, 0, 9]]);
  assert.deepEqual(moved.track, [3.5, -2, 5.5, 0]);
  assert.deepEqual(moved.sheet.strokes[0]!.pts, [2.5, -4, 12.5, 16]);
  assert.deepEqual(moved.overlays![0]!.transform, [1, 0, 9.5, 0, 1, 4]);
  const clean = (v: unknown) => JSON.parse(JSON.stringify(v));
  assert.deepEqual(clean(moveMarks(moved, by(-2.5, 4))), clean(e));
  assert.deepEqual(clean(moveMarks(e, by(0, 0))), clean(e));
});

test("la mappa posata sui tetti conta l'inclinazione dal tetto usuale", () => {
  const b = (height: number, corners: number, isPart = false) => ({ rings: [new Array(corners * 2).fill(0) as number[]], height, roofHeight: 2, isPart });
  assert.equal(usualRoof([b(10, 4), b(20, 6), b(30, 8), b(90, 9, true)]), 19);
  assert.equal(usualRoof([]), 0);
});
