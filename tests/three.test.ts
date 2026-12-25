import assert from "node:assert/strict";
import { test } from "node:test";
import { canPlace, stereoHeights, wholePlate } from "../src/vision/stereo.ts";
import { CELL, footprints, LAT, LON, N, photograph, SHOTS } from "./town.ts";

test("con tre fotografie il suolo va al suo posto, le altezze si rifiutano", () => {
  const shots = SHOTS.slice(0, 3);
  const plates = shots.map((s, i) => ({ key: `r${i}`, date: s.day, lum: photograph(s.lean, s.shift, s.day, s.hour, 20 + i) }));
  const storeyed = footprints.map((f) => ({ ...f, storeys: 5 }));
  const found = stereoHeights({ plates, w: N, h: N, cell: CELL, lat: LAT, lon: LON, footprints: storeyed });
  assert.equal(found.sound, false);
  assert.ok(found.placed, `${found.clear.toFixed(2)}, ${found.scale}`);
  assert.match(found.reason!, /tre fotografie/);
  shots.forEach((shot, i) => {
    const row = found.plates[i]!;
    assert.ok(Math.hypot(row.shiftX - shot.shift[0], row.shiftZ - shot.shift[1]) < 1.2, `ripresa ${i}: ${row.shiftX.toFixed(1)}, ${row.shiftZ.toFixed(1)} contro ${shot.shift}`);
    assert.ok(wholePlate(row), `ripresa ${i}: ${row.found.toFixed(2)}`);
  });
});

test("dove Esri non dice che la fotografia è una sola, i tetti devono confermare di più", () => {
  assert.equal(wholePlate({ found: 0.6, single: true }), true);
  assert.equal(wholePlate({ found: 0.6 }), false);
  assert.equal(wholePlate({ found: 0.75 }), true);
  assert.equal(wholePlate({ found: 0.4, single: true }), false);
  assert.equal(canPlace({ sound: true }), true);
  assert.equal(canPlace({ sound: false, placed: true }), true);
  assert.equal(canPlace({ sound: false }), false);
});
