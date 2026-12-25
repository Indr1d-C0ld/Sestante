import { test } from "node:test";
import assert from "node:assert/strict";
import type { LidarOffer } from "../src/core/api.ts";
import { surveyedParts } from "../src/core/lidarParts.ts";
import { distanceToRings, insideRings, roofGridAt } from "../src/core/roofs.ts";
import { applyLidar, benchmark } from "../src/field/lidarTools.ts";
import type { Building } from "../src/field/load.ts";
import { cellCentre, cellsInside, cellUnder, laySurvey, mapOffset, ownCells, riseOf, roofPatch } from "../src/vision/survey.ts";
import type { Engine } from "../src/world/engine.ts";

const HALF = 60;
const N = 240;
const CELL = (HALF * 2) / N;
const box = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];

/** A street of narrow houses, wall to wall, each at a height of its own; one house with a low wing; a tree on the lawn. */
const HOUSES = [6, 14, 8, 18, 10].map((h, i) => ({ id: `casa${i}`, h, ring: box(-30 + i * 6, -10, -24 + i * 6, 0) }));
const WINGED = { id: "ali", ring: box(15, 10, 35, 22), wing: 23, tall: 16, low: 5 };
const GROUND = 100;

function surveyed(x: number, z: number) {
  for (const row of HOUSES) if (x > row.ring[0]! && x < row.ring[2]! && z > row.ring[1]! && z < row.ring[5]!) return row.h;
  if (x > 15 && x < 35 && z > 10 && z < 22) return x < WINGED.wing ? WINGED.tall : WINGED.low;
  if (Math.hypot(x + 20, z - 30) < 3) return 9;
  return 0;
}

const grid = (kind: string, cols: number, rows: number) =>
  Float32Array.from({ length: cols * rows }, (_, k) => GROUND + (kind === "dsm" ? surveyed((((k % cols) + 0.5) / cols) * 2 * HALF - HALF, ((Math.floor(k / cols) + 0.5) / rows) * 2 * HALF - HALF) : 0));

const offer = { id: "prova", name: "Rilievo di prova", resolution: CELL, surface: true } as LidarOffer;

/** The world as it stands over a leaning plate: the map carried by `moved`, the survey still in its real place. */
function world(moved: { x: number; z: number }) {
  const shift = (ring: number[]) => ring.map((v, i) => v + (i % 2 ? moved.z : moved.x));
  const building = (id: string, ring: number[], area: number) =>
    ({ id, rings: [shift(ring)], tags: {}, height: 9, top: GROUND + 9, base: GROUND, source: "tipo edilizio", confidence: 0.2, levels: 0, roofShape: "flat", roofFrom: "nessuna", roofHeight: 0, minHeight: 0, isPart: false, hidden: false, area }) as unknown as Building;
  // The plate shows the lawn's tree where it is, and one that is not there; the third stands half a metre from a wall.
  const tree = (x: number, z: number, source = "ripresa") => ({ x, z, r: 2, h: 6, source, origin: "stima" });
  const analysis = { width: N, height: N, classMap: new Uint8Array(N * N * 4), gainMap: new Uint8Array(N * N * 4), sun: { sunAzimuth: 180, altitude: 45, method: "data" }, shadowsWeak: false };
  const plate = { trees: [tree(-20, 30), tree(40, -40), tree(-27, 0.5)], analysis, ref: { kind: "wayback", capture: null } };
  const engine = {
    data: { buildings: [...HOUSES.map((row) => building(row.id, row.ring, 60)), building(WINGED.id, WINGED.ring, 240)], projection: { halfX: HALF, halfZ: HALF }, frame: moved, spec: { bbox: { s: 0, n: 1, w: 0, e: 1 } }, plate },
    plate,
    refreshBuildings() {},
    refreshTrees() {},
  };
  return engine as unknown as Engine;
}

const answered = async <T>(run: () => Promise<T>) => {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const q = new URL(url, "http://prova").searchParams;
    return { ok: true, arrayBuffer: async () => grid(q.get("kind")!, Number(q.get("cols")), Number(q.get("rows"))).buffer };
  }) as unknown as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
};

const MOVED = { x: 3.2, z: -1.7 };

test("il rilievo segue la mappa: ogni punto del mondo trova la sua cella", () => {
  const s = laySurvey(grid("dsm", N, N), grid("dtm", N, N), N, N, HALF, HALF, MOVED);
  for (const k of [0, 137, N * 80 + 33, N * N - 1]) {
    const at = cellCentre(s, k);
    assert.equal(cellUnder(s, at.x, at.z), k);
  }
  assert.equal(cellUnder(s, -HALF + MOVED.x - 0.1, 0), -1);
  // The middle of the second house, where the world shows it.
  assert.equal(riseOf(s, cellUnder(s, -21 + MOVED.x, -5 + MOVED.z)), 14);
  const ring = HOUSES[1]!.ring.map((v, i) => v + (i % 2 ? MOVED.z : MOVED.x));
  const cells = cellsInside(s, [ring]);
  assert.ok(cells.length > 200);
  assert.ok(cells.every((k) => riseOf(s, k) === 14));
  assert.equal(roofGridAt(roofPatch(s, ring), -21 + MOVED.x, -5 + MOVED.z), 14);
});

test("con la mappa spostata il laser dà a ogni casa la sua altezza, non quella della vicina", async () => {
  for (const moved of [{ x: 0, z: 0 }, MOVED, { x: -4, z: 2.5 }]) {
    const engine = world(moved);
    const report = await answered(() => applyLidar(engine, offer));
    for (const row of HOUSES) {
      const b = engine.data.buildings.find((item) => item.id === row.id)!;
      assert.equal(b.height, row.h, `${row.id} con la mappa spostata di ${moved.x}, ${moved.z}`);
      assert.equal(b.source, "LiDAR");
      assert.ok(!b.hidden, "una casa sola non si divide");
    }
    // Only the house with two wings splits, and its parts stay under the outline the world shows.
    assert.deepEqual(report.parts, { outlines: 1, parts: 2 });
    const parts = engine.data.buildings.filter((b) => b.isPart).sort((a, b) => a.height - b.height);
    assert.deepEqual(parts.map((b) => b.height), [WINGED.low, WINGED.tall]);
    for (const part of parts) for (let i = 0; i < part.rings[0]!.length; i += 2) {
      assert.ok(part.rings[0]![i]! > 15 + moved.x - 1 && part.rings[0]![i]! < 35 + moved.x + 1);
      assert.ok(part.rings[0]![i + 1]! > 10 + moved.z - 1 && part.rings[0]![i + 1]! < 22 + moved.z + 1);
    }
  }
});

test("gli alberi si leggono dove li mostra la foto, e non prendono l'altezza dei muri", async () => {
  const engine = world({ x: 0, z: -4 });
  const report = await answered(() => applyLidar(engine, offer));
  // The tree by the wall reaches cells of the real house, which the map, moved north, no longer covers.
  assert.deepEqual(report.trees, { measured: 1, removed: 2 });
  assert.deepEqual(engine.plate.trees.map((tree) => [tree.x, tree.z, tree.h, tree.origin]), [[-20, 30, 9, "laser"]]);
});

test("il banco giudica le altezze sotto la casa giusta", async () => {
  for (const moved of [{ x: 0, z: 0 }, MOVED]) {
    const engine = world(moved);
    for (const row of HOUSES) engine.data.buildings.find((b) => b.id === row.id)!.height = row.h;
    engine.data.buildings = engine.data.buildings.filter((b) => b.id !== WINGED.id);
    const report = await answered(() => benchmark(engine, offer));
    assert.equal(report.heights[0]!.n, HOUSES.length);
    assert.equal(report.heights[0]!.typical, 0);
    assert.ok(report.roofSurface!.model < 0.01);
  }
});

/** Heights as a function of the place, seen by the laser under the outlines the map draws. */
async function measured(heightAt: (x: number, z: number) => number, outlines: { id: string; ring: number[]; extra?: Partial<Building> }[]) {
  const engine = world({ x: 0, z: 0 });
  const [model] = engine.data.buildings;
  engine.data.buildings = outlines.map((row) => {
    const width = row.ring[2]! - row.ring[0]!;
    return { ...model!, id: row.id, rings: [row.ring], area: width * (row.ring[5]! - row.ring[1]!), ...row.extra };
  });
  engine.plate.trees.length = 0;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const q = new URL(url, "http://prova").searchParams;
    const cols = Number(q.get("cols"));
    const rows = Number(q.get("rows"));
    const cells = Float32Array.from({ length: cols * rows }, (_, k) => GROUND + (q.get("kind") === "dsm" ? heightAt((((k % cols) + 0.5) / cols) * 2 * HALF - HALF, ((Math.floor(k / cols) + 0.5) / rows) * 2 * HALF - HALF) : 0));
    return { ok: true, arrayBuffer: async () => cells.buffer };
  }) as unknown as typeof fetch;
  try {
    return { report: await applyLidar(engine, { ...offer, resolution: 1 } as LidarOffer), of: (id: string) => engine.data.buildings.find((b) => b.id === id)!, all: engine.data.buildings };
  } finally {
    globalThis.fetch = real;
  }
}

test("una casa bassa fra due palazzi non prende l'altezza del muro accanto", async () => {
  // Map and survey disagree by a metre: the tall wall falls inside the low house's outline, all along one side.
  const street = (x: number, z: number) => (z < -5 || z > 5 ? 0 : x < 1 ? 24 : x < 9 ? 8 : 21);
  const { of, all, report } = await measured(street, [{ id: "bassa", ring: box(0, -5, 8, 5) }, { id: "alta", ring: box(-20, -5, 0, 5) }]);
  assert.equal(of("bassa").height, 8);
  assert.equal(of("alta").height, 24);
  assert.ok(!of("bassa").hidden, "la striscia del vicino non è un'ala");
  assert.equal(all.length, 2);
  assert.equal(report.parts, undefined);
});

test("dove c'è solo il muro del vicino l'altezza di prima resta", async () => {
  const { of, report } = await measured((x) => (x < 1 ? 24 : 0), [{ id: "sparita", ring: box(0, -5, 8, 5) }]);
  assert.equal(of("sparita").height, 9);
  assert.equal(of("sparita").source, "tipo edilizio");
  assert.equal(report.seen, 0);
});

test("un tetto che nessuna gronda spiega sta alla quota della maggior parte, non del suo angolo più alto", async () => {
  // Terraces and wells three metres wide: too broken for one roof, too small for parts of their own.
  const broken = (x: number, z: number) => (Math.abs(x) > 12 || Math.abs(z) > 12 ? 0 : Math.floor((x + 60) / 3) % 2 === 0 && Math.floor((z + 60) / 3) % 2 === 0 ? 20 : 11);
  const outline = box(-12, -12, 12, 12);
  const { of } = await measured(broken, [{ id: "terrazze", ring: outline }]);
  const b = of("terrazze");
  assert.deepEqual([b.height, b.roofShape, b.roofHeight, b.roofFrom, b.hidden], [11, "flat", 0, "LiDAR", false]);
  // The same under a dome the map draws: its shape stays, with the height the laser gives it.
  const domed = (await measured(broken, [{ id: "cupola", ring: outline, extra: { roofShape: "dome", roofFrom: "mappa", roofHeight: 6 } }])).of("cupola");
  assert.deepEqual([domed.height, domed.roofShape], [20, "dome"]);
});

test("un tetto alto ma continuo si disegna com'è rilevato", async () => {
  // A nave: walls at 12 m, the ridge at 22, forty-five degrees. More than 5 m between ridge and median, and no steps.
  const nave = (x: number, z: number) => (Math.abs(x) > 10 || Math.abs(z) > 25 ? 0 : 22 - Math.abs(x));
  const { of } = await measured((x, z) => nave(x, z) && nave(x, z) + Math.max(0, 4 - Math.abs(x)) * 0.5, [{ id: "navata", ring: box(-10, -25, 10, 25) }]);
  assert.equal(of("navata").roofShape, "rilevato");
  assert.ok(of("navata").height > 21);
  assert.ok(of("navata").roofHeight > 5);
});

test("le celle di una sagoma stretta sono la sua metà interna", () => {
  const s = laySurvey(new Float32Array(120 * 120), new Float32Array(120 * 120), 120, 120, HALF, HALF);
  const wide = [box(0, 0, 10, 10)];
  assert.equal(ownCells(s, wide, cellsInside(s, wide)).length, 64);
  const narrow = [box(0, 0, 2, 10)];
  assert.ok(ownCells(s, narrow, cellsInside(s, narrow)).length > 0);
});

test("un corpo basso sotto un tetto regolare non si alza alla gronda, e i contorni restano quelli della mappa", async () => {
  // A front 12 m tall with a 4 m shop behind it: a third of the outline, too little to upset the whole roof's figures.
  const shop = (x: number, z: number) => (x < 0 || x > 30 || z < 0 || z > 12 ? 0 : x < 20 ? 12 : 4);
  const { of, all, report } = await measured(shop, [{ id: "isolato", ring: box(0, 0, 30, 12) }]);
  assert.ok(of("isolato").hidden);
  const parts = all.filter((b) => b.id.startsWith("isolato:")).sort((a, b) => b.height - a.height);
  assert.deepEqual(parts.map((b) => b.height), [12, 4]);
  assert.deepEqual(report.parts, { outlines: 1, parts: 2 });
  // Every corner of the outline is a corner of a part, exactly.
  const corners = parts.flatMap((b) => b.rings[0]!.flatMap((_, i, r) => (i % 2 ? [] : [`${r[i]},${r[i + 1]}`])));
  for (const corner of ["0,0", "30,0", "30,12", "0,12"]) assert.ok(corners.includes(corner), corner);
});

test("una corte che la mappa non segna resta aperta", async () => {
  const block = (x: number, z: number) => (Math.abs(x) > 15 || Math.abs(z) > 15 || (Math.abs(x) < 4 && Math.abs(z) < 4) ? 0 : 14);
  const { all } = await measured(block, [{ id: "corte", ring: box(-15, -15, 15, 15) }]);
  const [ring] = all.filter((b) => b.id.startsWith("corte:"));
  assert.equal(ring!.rings.length, 2);
  assert.equal(ring!.height, 14);
});

test("lungo un lato obliquo le parti seguono la mappa, non i gradini del rilievo", () => {
  const turn = (x: number, z: number) => [x * Math.cos(0.4) - z * Math.sin(0.4) + 30, x * Math.sin(0.4) + z * Math.cos(0.4) + 10];
  const outline = [[...turn(0, 0), ...turn(30, 0), ...turn(30, 14), ...turn(0, 14)]];
  const [cols, rows] = [70, 50];
  const heights = new Float32Array(cols * rows);
  const inside = new Uint8Array(cols * rows);
  for (let k = 0; k < cols * rows; k++) {
    const [x, z] = [(k % cols) + 0.5, Math.floor(k / cols) + 0.5];
    inside[k] = insideRings(x, z, outline) ? 1 : 0;
    heights[k] = (x - 30) * Math.cos(0.4) + (z - 10) * Math.sin(0.4) < 18 ? 15 : 5;
  }
  const { parts } = surveyedParts({ heights, inside, outline, cols, rows, x0: 0, z0: 0, cell: 1 });
  assert.equal(parts.length, 2);
  for (let i = 0; i < 4; i++) {
    const [x, z] = [outline[0]![i * 2]!, outline[0]![i * 2 + 1]!];
    assert.ok(parts.some((p) => p.rings[0]!.some((v, k) => k % 2 === 0 && v === x && p.rings[0]![k + 1] === z)), `angolo ${i}`);
  }
  // Along a long side, no part strays from the map's line.
  for (let s = 1; s < 30; s++) {
    const [x, z] = turn(s, 0) as [number, number];
    assert.ok(Math.min(...parts.map((p) => distanceToRings(x, z, p.rings))) < 0.05, `a ${s} m`);
  }
});

test("con celle di mezzo metro un pezzo sotto i 12 metri quadri non lascia un buco", () => {
  const [cols, rows] = [60, 60];
  const heights = new Float32Array(cols * rows).fill(10);
  // 6 m2 of dormer, four metres above the roof: 24 cells, over the old limit of 12.
  for (let j = 20; j < 24; j++) for (let i = 20; i < 26; i++) heights[j * cols + i] = 14;
  const { parts } = surveyedParts({ heights, inside: new Uint8Array(cols * rows).fill(1), cols, rows, x0: 0, z0: 0, cell: 0.5 });
  assert.equal(parts.length, 1);
  assert.equal(parts[0]!.rings.length, 1);
});

test("una mappa tutta fuori posto si riconosce dai muri, una a posto si lascia dov'è", () => {
  const side = 240;
  const town = Array.from({ length: 64 }, (_, n) => ({ x: -100 + (n % 8) * 26, z: -100 + Math.floor(n / 8) * 26 }));
  const dsm = new Float32Array(side * side);
  for (let k = 0; k < dsm.length; k++) {
    const [x, z] = [(k % side) + 0.5 - side / 2, Math.floor(k / side) + 0.5 - side / 2];
    if (town.some((b) => x > b.x && x < b.x + 14 && z > b.z && z < b.z + 12)) dsm[k] = 9;
  }
  const survey = laySurvey(dsm, new Float32Array(side * side), side, side, side / 2, side / 2);
  const mapped = (dx: number, dz: number) => town.map((b) => ({ rings: [box(b.x + dx, b.z + dz, b.x + dx + 14, b.z + dz + 12)], area: 168, hidden: false, isPart: false }));
  const found = mapOffset(survey, mapped(1.6, -1.2))!;
  assert.ok(Math.hypot(found.x + 1.6, found.z - 1.2) < 0.6, JSON.stringify(found));
  assert.ok(found.walls[1] > found.walls[0] + 0.2);
  assert.equal(mapOffset(survey, mapped(0, 0)), null);
  // Each outline wrong its own way: nothing to move as a whole.
  assert.equal(mapOffset(survey, mapped(0, 0).map((b, n) => ({ ...b, rings: [b.rings[0]!.map((v, i) => v + (i % 2 ? (n % 3) - 1 : ((n >> 1) % 3) - 1))] }))), null);
  assert.equal(mapOffset(survey, mapped(1.6, -1.2).slice(0, 6)), null);
});

test("una chiesa con un'altezza sola sulla mappa tiene la navata e ha il campanile", async () => {
  const church = (x: number, z: number) => (x < -20 || x > 20 || z < -8 || z > 8 ? 0 : x < -13 && Math.abs(z) < 3.5 ? 40 : 15);
  const mapped = (height: number, extra: Partial<Building> = {}) =>
    measured(church, [{ id: "chiesa", ring: box(-20, -8, 20, 8), extra: { tags: { building: "church" }, height, top: GROUND + height, source: "OSM height", ...extra } }]);

  const nave = await mapped(14);
  assert.ok(!nave.of("chiesa").hidden);
  assert.equal(nave.of("chiesa").height, 14, "l'altezza della mappa resta alla navata");
  const [tower, ...others] = nave.all.filter((b) => b.isPart);
  assert.equal(others.length, 0);
  assert.equal(tower!.height, 40);
  assert.equal(tower!.standsIn, "chiesa");

  // The spire's height, written on the whole church, had raised the nave to it.
  const spire = await mapped(41);
  assert.ok(spire.of("chiesa").hidden);
  assert.deepEqual(spire.all.filter((b) => b.isPart).map((b) => b.height).sort((a, b) => a - b), [15, 40]);

  // Little turrets mapped apart do not stand for the tower; the tower itself, mapped apart, does.
  const withPart = (ring: number[], area: number) => measured(church, [
    { id: "chiesa", ring: box(-20, -8, 20, 8), extra: { tags: { building: "church" }, height: 14, top: GROUND + 14, source: "OSM height" } },
    { id: "parte", ring, extra: { isPart: true, standsIn: "chiesa", area, source: "OSM height" } },
  ]);
  assert.equal((await withPart(box(10, 2, 12, 4), 4)).all.length, 3);
  assert.equal((await withPart(box(-20, -3.5, -13, 3.5), 49)).all.length, 2);

  // The block next door, a couple of metres inside the outline, is not a belfry.
  const beside = await measured((x, z) => (x > -40 && x < -17 && Math.abs(z) < 8 ? 24 : x >= -17 && x < 20 && Math.abs(z) < 8 ? 9 : 0), [{ id: "chiesa", ring: box(-20, -8, 20, 8), extra: { tags: { building: "church" }, height: 8, top: GROUND + 8, source: "OSM height" } }]);
  assert.equal(beside.all.length, 1);

  // Neither body, a height set by hand, or an office block: the map stays as it is.
  for (const other of [await mapped(25), await mapped(14, { source: "ripresa" }), await mapped(14, { tags: { building: "office" } })]) {
    assert.equal(other.all.length, 1);
    assert.ok(!other.of("chiesa").hidden);
  }
});
