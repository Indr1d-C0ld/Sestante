import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { plateShift } from "../src/core/move.ts";
import { clipRing, pieceAt, pieceSeeing, within, type Piece } from "../src/core/parts.ts";
import { sunPosition } from "../src/core/solar.ts";
import { leanOf, piecesOf, plateKey, poseFor, type Capture, type FieldSpec, type PlatePose, type PlateRef } from "../src/core/types.ts";
import { analyzePlate, type AnalysisInput } from "../src/vision/analyze.ts";
import { leanRoofs } from "../src/world/buildings.ts";
import { BOXES, DAY, footprints, LAT, LEAN, leaning, LON, MPP, ringOf, SIZE, TREES } from "./square.ts";

const east = [0, -50, 50, -50, 50, 50, 0, 50];

test("un buco nel contorno appartiene alla fotografia intorno", () => {
  const hole = [10, -10, 30, -10, 30, 10, 10, 10];
  assert.ok(within([east, hole], 5, 0));
  assert.ok(!within([east, hole], 20, 0));
  const pieces: Piece[] = [{ x: 0, y: 0 }, { x: 0, y: 0, rings: [east, hole] }];
  assert.deepEqual([pieceAt(pieces, -5, 0), pieceAt(pieces, 5, 0), pieceAt(pieces, 20, 0)], [0, 1, 0]);
});

test("un edificio è della fotografia che ne mostra il tetto", () => {
  // The first leans east by half its height, the second west: near the seam the roof may stand in the other photograph.
  const pieces: Piece[] = [{ x: 0.5, y: 0 }, { x: 0.5, y: 0, rings: [east] }];
  assert.equal(pieceSeeing(pieces, -20, 0, 20), 0);
  assert.equal(pieceSeeing(pieces, -5, 0, 20), 1);
  assert.equal(pieceSeeing(pieces, 5, 0, 20), 1);
  // Shown by neither: it stays with the ground it stands on.
  const away: Piece[] = [{ x: 0.5, y: 0 }, { x: -0.5, y: 0, rings: [east] }];
  assert.equal(pieceSeeing(away, -5, 0, 20), 0);
  assert.equal(pieceSeeing([], 0, 0, 10), 0);
});

test("un contorno tagliato sul riquadro tiene la stessa area interna", () => {
  const ring = [-100, -5, 100, -5, 100, 5, -100, 5];
  const cut = clipRing(ring, -10, -10, 10, 10);
  let area = 0;
  for (let i = 0, j = cut.length - 2; i < cut.length; j = i, i += 2) area += cut[j]! * cut[i + 1]! - cut[i]! * cut[j + 1]!;
  assert.ok(Math.abs(Math.abs(area / 2) - 200) < 1e-6);
  assert.ok(cut.every((v) => Math.abs(v) <= 10 + 1e-6));
  assert.equal(clipRing(ring, 200, 200, 300, 300).length, 0);
});

test("le parti valgono solo per la ripresa di cui si conoscono i contorni", () => {
  const capture = (date: string, sensor: string) => ({ date, sensor }) as Capture;
  const a: PlateRef = { kind: "wayback", release: 1, published: "", capture: capture("2020-05-01", "WV03") };
  const again: PlateRef = { ...a, release: 2 };
  const pose: PlatePose = { x: 3, z: -2, leanX: 0.2, leanZ: 0.1, source: "parallasse", detail: "", at: "", shot: "2020-05-01|WV03", parts: [{ capture: capture("2021-06-01", "LG01"), rings: [east], x: 1, z: 4, leanX: -0.3, leanZ: 0 }] };
  const spec = { poses: { [plateKey(a)]: pose } } as unknown as FieldSpec;
  // On its own ground the second photograph lies where the plate shows it, less its own shift.
  assert.deepEqual(piecesOf(pose), [{ x: 0.2, y: 0.1 }, { x: -0.3, y: 0, rings: [[-1, -54, 49, -54, 49, 46, -1, 46]] }]);
  assert.equal(leanOf({ spec }, a).pieces.length, 2);
  assert.equal(poseFor(spec, again)?.x, 3);
  assert.equal(poseFor(spec, again)?.parts, undefined);
  assert.deepEqual(leanOf({ spec }, again).pieces, []);
  assert.deepEqual(leanOf({ spec, lean: { x: 0.5, z: 0, source: "a mano", detail: "", plate: plateKey(a), at: "" } }, a).pieces, []);
});

test("un segno segue la fotografia su cui sta, e torna dov'era", () => {
  const capture = { date: "2021-06-01", sensor: "LG01" } as Capture;
  const pose: PlatePose = { x: 3, z: -2, leanX: 0.2, leanZ: 0.1, source: "parallasse", detail: "", at: "", parts: [{ capture, rings: [east], x: -1, z: 4, leanX: -0.3, leanZ: 0 }] };
  const [there, back] = [plateShift(null, pose), plateShift(pose, null)];
  assert.deepEqual(there(-20, 0), { x: -3, z: 2 });
  assert.deepEqual(there(20, 0), { x: 1, z: -4 });
  for (const [x, z] of [[-20, 0], [20, 0], [48, 40]] as const) {
    const gone = there(x, z);
    const home = back(x + gone.x, z + gone.z);
    assert.ok(Math.hypot(gone.x + home.x, gone.z + home.z) < 1e-9, `${x},${z}`);
  }
});

test("ogni tetto porta l'inclinazione della fotografia che lo mostra", () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("aGround", new THREE.Float32BufferAttribute([7, 0, 0, 7, 0, 0, 9, 0, 0], 3));
  geometry.userData.stands = [{ x: -30, z: 0, h: 10, start: 0, end: 2 }, { x: 30, z: 0, h: 10, start: 2, end: 3 }];
  const group = new THREE.Group().add(new THREE.Mesh(geometry));
  const read = () => [...geometry.getAttribute("aGround").array].map((v) => Number(v.toFixed(3)));
  leanRoofs(group, [{ x: 0.2, y: 0.1 }, { x: -0.3, y: 0.4, rings: [east] }]);
  assert.deepEqual(read(), [7, 0, 0, 7, 0, 0, 9, -0.5, 0.3]);
  leanRoofs(group, []);
  assert.deepEqual(read(), [7, 0, 0, 7, 0, 0, 9, 0, 0]);
});

test("su una ripresa cucita ogni parte è letta col suo sole e la sua inclinazione", () => {
  const seam = 400;
  const day = "2022-04-20";
  const other = { x: -0.28, z: 0.2 };
  // Two buildings are too few to tell the hour from their shadows: it falls back on the usual one, near enough here.
  const sun = sunPosition(new Date(Date.parse(`${day}T10:15:00Z`) - (LON / 15) * 3_600_000), LAT, LON);
  const rgba = leaning();
  const right = leaning(other, sun);
  for (let k = 0; k < SIZE * SIZE; k++) if (k % SIZE >= seam) rgba.set(right.subarray(k * 4, k * 4 + 4), k * 4);
  const read = (sewn: boolean) => {
    const own = { x: LEAN.x / MPP, y: LEAN.z / MPP };
    const lean: AnalysisInput["lean"] = {
      ...own,
      bodies: BOXES.map((b, i) => ({ rings: [ringOf(b)], h: b.h, owner: i })),
      pieces: sewn ? [own, { x: other.x / MPP, y: other.z / MPP, date: day, rings: [[seam, 0, SIZE, 0, SIZE, SIZE, seam, SIZE]] }] : undefined,
    };
    return analyzePlate({ rgba: new Uint8ClampedArray(rgba), width: SIZE, height: SIZE, mpp: MPP, lat: LAT, lon: LON, captureDate: DAY, footprints, roads: [], water: [], osmTrees: [], register: false, lean });
  };
  const [parts, whole] = [read(true), read(false)];
  const wrong = (result: typeof parts, i: number) => Math.abs((result.heights[`b${i}`]?.h ?? 0) - BOXES[i]!.h) / BOXES[i]!.h;
  // The first two stand in the first photograph, the last two in the second.
  for (const i of [0, 2, 1, 3]) assert.ok(wrong(parts, i) < 0.3, `edificio ${i}: ${BOXES[i]!.h} m, letti ${parts.heights[`b${i}`]?.h?.toFixed(1)} m`);
  assert.ok(wrong(whole, 1) + wrong(whole, 3) > wrong(parts, 1) + wrong(parts, 3) + 0.2, "letta come una sola fotografia sbaglia di più");
  const tree = TREES[1]!;
  const off = (result: typeof parts) => Math.min(...result.trees.map((row) => Math.hypot(row.x - tree.x * MPP, row.y - tree.y * MPP)));
  assert.ok(off(parts) < 1.6 && off(whole) > off(parts) + 0.8, `albero a ${off(parts).toFixed(1)} m, senza parti a ${off(whole).toFixed(1)} m`);
});
