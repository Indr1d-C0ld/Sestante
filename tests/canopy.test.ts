import assert from "node:assert/strict";
import { test } from "node:test";
import { quadkey } from "../server/canopy.ts";
import type { TreeReading } from "../src/vision/analyze.ts";
import { checkTrees, heightFromMap, topWithin, UNKNOWN, type CanopyMap } from "../src/vision/canopy.ts";

/** A map of one-metre cells with round crowns on it: [x, y, radius, metres]. */
function mapOf(crowns: [number, number, number, number][], size = 100): CanopyMap {
  const cells = new Uint8Array(size * size);
  for (const [x, y, r, h] of crowns)
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) if (Math.hypot(i + 0.5 - x, j + 0.5 - y) <= r) cells[j * size + i] = Math.max(cells[j * size + i]!, Math.round(h - Math.hypot(i + 0.5 - x, j + 0.5 - y) * 0.5));
  return { cells, cols: size, rows: size, cellX: 1, cellZ: 1, date: "2019-09-03" };
}
const tree = (x: number, y: number, over: Partial<TreeReading> = {}): TreeReading => ({ x, y, r: 3, h: 20, origin: "ombra", color: [0.2, 0.3, 0.1], kind: 0, source: "ripresa", ...over });
const clear = new Uint8Array(100 * 100);

test("la carta dà l'altezza, tranne dove l'ha già scritta la mappa", () => {
  const map = mapOf([[30, 30, 4, 14], [60, 60, 4, 14]]);
  const { trees, check } = checkTrees([tree(30, 30), tree(60, 60, { origin: "mappa", source: "osm", h: 9 })], map, { leafless: false, blocked: clear });
  assert.equal(trees[0]!.h, heightFromMap(14));
  assert.equal(trees[0]!.origin, "carta delle chiome");
  assert.equal(trees[0]!.plateH, 20);
  assert.equal(trees[1]!.h, 9);
  assert.deepEqual(check, { measured: 1, removed: 0, added: 0 });
});

test("dove la carta non vede nulla cade la chioma letta dalla lastra, non l'albero mappato", () => {
  const { trees, check } = checkTrees([tree(50, 50), tree(20, 20, { source: "osm", origin: "chioma" })], mapOf([]), { leafless: false, blocked: clear });
  assert.equal(check.removed, 1);
  assert.equal(trees.length, 1);
  assert.equal(trees[0]!.origin, "tipica");
  assert.equal(trees[0]!.h, heightFromMap(0));
});

test("sotto una nube la carta non dice nulla, e gli alberi restano com'erano", () => {
  const map = mapOf([]);
  map.cells.fill(UNKNOWN);
  assert.equal(topWithin(map, 50, 50, 5), null);
  const { trees, check } = checkTrees([tree(50, 50)], map, { leafless: true, blocked: clear });
  assert.equal(trees[0]!.h, 20);
  assert.equal(trees[0]!.origin, "ombra");
  assert.deepEqual(check, { measured: 0, removed: 0, added: 0 });
});

test("gli alberi mancanti si aggiungono solo senza foglie, fuori dagli edifici e una volta sola", () => {
  const map = mapOf([[30, 30, 4, 16], [70, 70, 4, 16], [50, 20, 4, 16]]);
  const blocked = new Uint8Array(clear.length);
  for (let j = 60; j < 80; j++) blocked.fill(1, j * 100 + 60, j * 100 + 80);
  const read = [tree(50, 20)];
  assert.equal(checkTrees(read.map((t) => ({ ...t })), map, { leafless: false, blocked }).check.added, 0);
  const { trees, check } = checkTrees(read, map, { leafless: true, blocked });
  assert.equal(check.added, 1);
  const added = trees.at(-1)!;
  assert.equal(added.source, "carta");
  assert.ok(Math.hypot(added.x - 30, added.y - 30) < 1.5);
});

test("il nome del file è il quadkey della casella", () => {
  assert.equal(quadkey(3, 5, 3), "213");
  assert.equal(quadkey(0, 0, 10), "0000000000");
});

test("sicuramente senza foglie solo d'inverno, e mai ai tropici", async () => {
  const { leafOff } = await import("../src/vision/analyze.ts");
  assert.deepEqual(["2025-01-13", "2025-03-25", "2024-04-30", "2025-07-01", "2025-10-15", "2025-11-09"].map((day) => leafOff(day, 48)), [true, true, false, false, false, true]);
  assert.equal(leafOff("2025-07-01", -34), true);
  assert.equal(leafOff("2025-01-13", 10), false);
  assert.equal(leafOff(null, 48), false);
});
