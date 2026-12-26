import assert from "node:assert/strict";
import test from "node:test";
import { behind, contacts, fromNeighbours, inCourtyard, isPublicWay, settle, shareOf, type Known } from "../src/core/neighbours.ts";

// The module of the world opens a worker as it loads, which Node does not have.
(globalThis as { Worker?: unknown }).Worker ??= class {};
const { applyStereo, removeStereo, stereoFollowers } = await import("../src/field/stereoTools.ts");

const box = (x: number, z: number, w: number, d: number) => [x, z, x + w, z, x + w, z + d, x, z + d];

test("a house wedged in a terrace touches on two sides, whichever way its outline runs", () => {
  const middle = box(10, 0, 5, 10);
  const back = [...middle].reduce<number[]>((out, _, i) => (i % 2 ? out : [middle[i]!, middle[i + 1]!, ...out]), []);
  for (const ring of [middle, back]) {
    const [own, , , alone] = contacts([[ring], [box(0, 0, 10, 10)], [box(15, 0, 10, 10)], [box(100, 100, 6, 6)]]);
    assert.ok(Math.abs(own! - 20 / 30) < 0.08, `${own}`);
    assert.equal(alone, 0);
  }
});

test("a building in another's courtyard does not touch it", () => {
  const [, inside] = contacts([[box(0, 0, 40, 40), box(10, 10, 20, 20)], [box(17, 17, 6, 6)]]);
  assert.equal(inside, 0);
});

test("a small body alone stays low, the same body wedged between houses stands as tall as they do", () => {
  const known: Known[] = [0, 1, 2, 3].map((i) => ({ x: i * 20, z: 0, area: 200, contact: 1, h: 18 }));
  const plan = { x: 30, z: 15, area: 30 };
  const alone = fromNeighbours({ ...plan, contact: 0 }, known)!;
  const wedged = fromNeighbours({ ...plan, contact: 1 }, known)!;
  assert.ok(alone > 4 && alone < 6, `${alone}`);
  assert.ok(wedged > 15 && wedged < 18, `${wedged}`);
  assert.ok(shareOf({ area: 400, contact: 0 }) > shareOf({ area: 40, contact: 0 }));
});

test("with fewer than three neighbours the guess stays", () => {
  const known: Known[] = [{ x: 10, z: 0, area: 200, contact: 1, h: 18 }, { x: 20, z: 0, area: 200, contact: 1, h: 18 }, { x: 900, z: 0, area: 200, contact: 1, h: 18 }];
  assert.equal(fromNeighbours({ x: 0, z: 0, area: 50, contact: 0 }, known), null);
  assert.equal(settle(9, null), 9);
  assert.equal(settle(4, 9), 6);
});

test("applying the heights moves the unmeasured neighbours too, and taking them off puts everything back", () => {
  const make = (id: string, x: number, area: number, contact: number, height: number, source: string) =>
    ({ id, rings: [box(x, 0, 10, 10)], area, contact, height, top: height + 5, source, confidence: 0.3, levels: 4, roofHeight: 0, isPart: false, hidden: false, guess: height, tags: {} });
  const buildings = [make("a", 0, 200, 1, 12, "quartiere"), make("b", 20, 200, 1, 12, "quartiere"), make("c", 40, 200, 1, 12, "quartiere"), make("shed", 25, 25, 0, 12, "quartiere"), make("mapped", 60, 25, 0, 12, "OSM height")];
  const engine = { data: { buildings } } as never;
  const summary = { heights: { a: [18, 2], b: [18, 2], c: [18, 2] }, plates: [] } as never;
  const start = structuredClone(buildings);
  assert.deepEqual(stereoFollowers(engine, summary).map((row) => row.b.id), ["shed"]);
  assert.equal(applyStereo(engine, summary), 3);
  const shed = buildings[3]!;
  assert.ok(shed.height < 9, `${shed.height}`);
  assert.equal(shed.source, "quartiere");
  assert.ok(Math.abs(shed.top - shed.height - 5) < 1e-9);
  assert.equal(buildings[4]!.height, 12);
  const once = shed.height;
  applyStereo(engine, summary);
  assert.equal(shed.height, once);
  removeStereo(engine);
  for (const [i, b] of buildings.entries()) for (const key of ["height", "top", "source", "levels"] as const) assert.equal(b[key], start[i]![key]);
});

test("a body behind the houses is in a courtyard; the houses, and a farm in open ground, are not", () => {
  // Four houses round a yard, streets outside them on every side.
  const plans = [[box(0, 0, 40, 10)], [box(0, 30, 40, 10)], [box(0, 10, 10, 20)], [box(30, 10, 10, 20)], [box(16, 16, 8, 8)], [box(300, 300, 12, 12)]];
  const ways = [{ pts: [-5, -5, 45, -5, 45, 45, -5, 45, -5, -5], width: 6 }];
  assert.deepEqual(inCourtyard(plans, ways), [false, false, false, false, true, false]);
  // A street into the yard, through the gap a missing house leaves, brings it out.
  assert.equal(inCourtyard(plans, [...ways, { pts: [20, -5, 20, 14], width: 4 }])[4], false);
});

test("paths count as streets only with a name, and passages under a house never", () => {
  assert.ok(isPublicWay({ highway: "residential" }));
  assert.ok(!isPublicWay({ highway: "footway" }));
  assert.ok(isPublicWay({ highway: "steps", name: "Scala Santa" }));
  assert.ok(!isPublicWay({ highway: "residential", tunnel: "building_passage" }));
});

test("a courtyard lowers a guess, never lifts a shed", () => {
  assert.ok(Math.abs(behind(10, true) - 6) < 1e-9);
  assert.equal(behind(10, false), 10);
  assert.equal(behind(3, true), 2.5);
  assert.equal(behind(2, true), 2);
});
