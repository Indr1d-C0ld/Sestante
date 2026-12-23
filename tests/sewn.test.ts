import assert from "node:assert/strict";
import { test } from "node:test";
import { FOUND_NEEDED, SHADOW_SHORTFALL } from "../src/vision/stereo.ts";
import { HOUSES, middle, N, photograph, SHOTS, withSewn } from "./town.ts";

test("di una ripresa cucita si trova la geometria di ogni parte", () => {
  const passes = [
    { lean: [0.32, -0.12], shift: [1.5, 0.5], day: "2018-07-01", hour: 11 },
    { lean: [-0.3, -0.2], shift: [-1.2, 1], day: "2018-04-20", hour: 10.5 },
  ] as typeof SHOTS;
  const [a, b] = passes.map((s, i) => photograph(s.lean, s.shift, s.day, s.hour, 31 + i));
  const found = withSewn(Uint8Array.from(a!, (v, k) => (k % N < N / 2 ? v : b![k]!)), passes.map((s) => s.day));
  assert.ok(found.sound);
  const rows = found.plates.filter((row) => row.key === "cucita");
  assert.deepEqual(rows.map((row) => [row.part, row.date]), [[0, "2018-07-01"], [1, "2018-04-20"]]);
  rows.forEach((row, i) => {
    const { lean, shift } = passes[i]!;
    assert.ok(row.found >= FOUND_NEEDED, `parte ${i}: ${row.found.toFixed(2)}`);
    assert.ok(Math.hypot(row.leanX / SHADOW_SHORTFALL - lean[0], row.leanZ / SHADOW_SHORTFALL - lean[1]) < 0.09, `inclinazione della parte ${i}: ${row.leanX.toFixed(2)}, ${row.leanZ.toFixed(2)}`);
    assert.ok(Math.hypot(row.shiftX - shift[0], row.shiftZ - shift[1]) < 1.2, `suolo della parte ${i}: ${row.shiftX.toFixed(1)}, ${row.shiftZ.toFixed(1)}`);
  });
  const truth = new Map(HOUSES.map((h) => [h.id, h.h]));
  assert.ok(middle(found.heights.filter((r) => r.sure).map((r) => Math.abs(r.h * SHADOW_SHORTFALL - truth.get(r.id)!))) < 1.2);
});
