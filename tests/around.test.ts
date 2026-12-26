import assert from "node:assert/strict";
import { test } from "node:test";
import { aroundHeights, farLines, joinLand, landSampler, saidHeight, type Outline } from "../src/core/around.ts";

const flat = (h: number, size = 21, span = 2000) => ({ size, span, heights: new Float32Array(size * size).fill(h) });
const row = (x: number, z: number, said = Number.NaN): Outline => ({ x, z, area: 150, tags: {}, said, kind: 9 });

test("the outer land meets the inner rim and goes back to its own heights farther out", () => {
  const land = flat(100);
  joinLand(land, () => 92, 300, 400);
  const at = landSampler(land);
  assert.ok(Math.abs(at(300, 0) - 92) < 0.01);
  assert.ok(Math.abs(at(0, -500) - 96) < 0.01);
  assert.ok(Math.abs(at(900, 0) - 100) < 0.01);
});

test("two lines of the grid stand exactly on the rim, in order", () => {
  const lines = farLines(flat(0), 333);
  assert.ok(lines.includes(-333) && lines.includes(333));
  assert.ok(lines.every((v, i) => i === 0 || v > lines[i - 1]!));
  // A rim as wide as the land leaves the grid alone.
  assert.equal(farLines(flat(0), 1000)[0], -1000);
});

test("the map's height wins, storeys come next, nothing is said otherwise", () => {
  const metres = (text: string | undefined) => Number.parseFloat(text ?? "");
  assert.equal(saidHeight({ height: "12", "building:levels": "9" }, metres), 12);
  assert.ok(saidHeight({ "building:levels": "3" }, metres) >= 9.6);
  assert.ok(Number.isNaN(saidHeight({}, metres)));
});

test("a building without a height goes towards its neighbours, one far from all keeps the usual guess", () => {
  const tall = [row(0, 20, 24), row(20, 0, 24), row(-20, 0, 24), row(0, -20, 24)];
  const height = aroundHeights(tall, []);
  assert.equal(height(tall[0]!), 24);
  assert.ok(height(row(0, 0)) > 12);
  assert.ok(Math.abs(height(row(1500, 0)) - 9) < 1e-9);
});
