import test from "node:test";
import assert from "node:assert/strict";
import { belfry, COVERED, heightBelongsTo, monumentOf, partsCover, stackedAt, worshipBody, worshipShadow } from "../src/core/monuments.ts";
import { surveyedParts, towerCells } from "../src/core/lidarParts.ts";

const square = (x: number, z: number, side: number) => [x, z, x + side, z, x + side, z + side, x, z + side];
const body = (ring: number[], area: number, tagHeight: number | null, minHeight = 0) => ({ rings: [ring], area, tagHeight, minHeight });

test("chiese, torri e fortezze si riconoscono dalle etichette, un traliccio o un palazzo no", () => {
  assert.equal(monumentOf({ building: "church" }), "culto");
  assert.equal(monumentOf({ building: "yes", amenity: "place_of_worship" }), "culto");
  assert.equal(monumentOf({ building: "apartments", amenity: "place_of_worship" }), null);
  assert.equal(monumentOf({ building: "yes", man_made: "tower", "tower:type": "bell_tower" }), "torre");
  assert.equal(monumentOf({ building: "yes", man_made: "tower", "tower:type": "communication" }), null);
  assert.equal(monumentOf({ building: "yes", historic: "castle" }), "fortezza");
  assert.equal(monumentOf({ building: "yes", historic: "castle", castle_type: "manor" }), null);
  assert.ok(belfry({ "tower:type": "bell_tower" }));
  assert.ok(!belfry({ building: "tower", "tower:type": "defensive" }));
});

test("la torre del Duomo di Utrecht finisce dove comincia il corpo che regge", () => {
  const whole = body(square(0, 0, 20), 400, 112.32);
  const octagon = body(square(5, 5, 11), 121, 68.08, 38.6);
  const spire = body(square(6, 6, 8), 64, 106.75, 68.08);
  const cross = body(square(9, 9, 1), 1, 112.32, 106.75);
  const all = [whole, octagon, spire, cross];
  assert.equal(stackedAt(whole, all), 38.6);
  // Una corona di pinnacoli, o un balcone, non tagliano quello che li regge.
  assert.equal(stackedAt(whole, [whole, body(square(0, 0, 2), 4, 112, 100)]), null);
  assert.equal(stackedAt(whole, [whole, body(square(5, 5, 11), 121, 60, 38)]), null);
});

test("una chiesa di cui la mappa disegna solo il campanile tiene la navata", () => {
  const nave = body(square(0, 0, 30), 900, null);
  assert.ok(partsCover(nave, [body(square(0, 0, 8), 64, 50)]) < COVERED);
  assert.ok(partsCover(nave, [body(square(0, 0, 30), 900, 20)]) > 0.95);
  assert.equal(partsCover(nave, [body(square(0, 0, 30), 900, 20, 10)]), 0);
});

test("un'ombra impossibile per una chiesa di quella pianta non fa testo", () => {
  assert.ok(Math.abs(worshipBody(1000) - 18.5) < 1e-9);
  assert.equal(worshipShadow(4.3, 1265), false);
  assert.equal(worshipShadow(3.1, 1048), false);
  assert.equal(worshipShadow(17, 1167), true);
});

test("una guglia nel laser resta intera, staccata dalla navata, con la sua cima", () => {
  const cols = 40;
  const rows = 24;
  const heights = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const d = Math.max(Math.abs(i - 5), Math.abs(j - 12));
      heights[j * cols + i] = d <= 4 ? 60 - d * 7 : 15 + 4 * (1 - Math.abs(j - 11.5) / 12);
    }
  }
  const grid = { heights, inside: new Uint8Array(cols * rows).fill(1), cols, rows, x0: 0, z0: 0, cell: 1 };
  const { towers, count } = towerCells(grid);
  assert.equal(count, 1);
  const { parts } = surveyedParts({ ...grid, towers });
  const tower = parts.find((part) => part.tower);
  assert.equal(parts.length, 2);
  assert.equal(tower!.tower!.top, 60);
  assert.ok(tower!.cells >= 75 && tower!.cells <= 81, `${tower!.cells}`);
  // Una navata senza torre non ne riceve una.
  assert.equal(towerCells({ ...grid, heights: heights.map((h) => Math.min(h, 19)) }).count, 0);
});

test("l'unica altezza di una chiesa va al corpo a cui somiglia", () => {
  // Angers: 75 m sulla mappa sono le guglie. Nizza: 11 m sono la navata.
  assert.equal(heightBelongsTo(75, 36, 73.8), "torre");
  assert.equal(heightBelongsTo(11, 12, 26.4), "navata");
  assert.equal(heightBelongsTo(50, 20, 80), null);
});
