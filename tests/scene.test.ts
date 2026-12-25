import assert from "node:assert/strict";
import { test } from "node:test";
import type { Building, LineFeature } from "../src/field/load.ts";
import { bayWidth, buildBuildings } from "../src/world/buildings.ts";
import { GROUND_LAYERS } from "../src/world/ground.ts";
import { pavedArea, pavingNamed, readPavings } from "../src/world/paving.ts";
import { junctions, layerCode, pavingMap, streetOf } from "../src/world/streets.ts";

const way = (tags: Record<string, string>, pts = [0, 0, 100, 0], width = 6): LineFeature => ({ id: "w", tags, pts, width });

const house = (ring: number[]): Building =>
  ({ id: "h", rings: [ring], tags: { building: "house" }, height: 9, minHeight: 0, source: "OSM height", confidence: 1, levels: 3, base: 0, top: 9, roofShape: "hipped", roofHeight: 2, roofTone: [0.5, 0.3, 0.2], isPart: false, hidden: false, area: 100, shadowHeight: null }) as unknown as Building;

/** Triangles whose winding disagrees with the normal of their first vertex: the renderer would cull or light them inside out. */
function reversed(geometry: import("three").BufferGeometry) {
  const p = geometry.getAttribute("position").array;
  const n = geometry.getAttribute("normal").array;
  const index = geometry.index!.array;
  let bad = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
    const u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!) as [number, number, number];
    const v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!) as [number, number, number];
    const d = (u[1] * v[2] - u[2] * v[1]) * n[a]! + (u[2] * v[0] - u[0] * v[2]) * n[a + 1]! + (u[0] * v[1] - u[1] * v[0]) * n[a + 2]!;
    if (d < -1e-6) bad++;
  }
  return bad;
}

test("facades and roofs face outwards, whichever way the map drew the plan", () => {
  for (const ring of [[0, 0, 12, 0, 12, 9, 0, 9], [0, 0, 0, 9, 12, 9, 12, 0]]) {
    const { walls, roofs } = buildBuildings([house(ring)], null);
    assert.ok(walls.length && roofs.length);
    for (const mesh of [...walls, ...roofs]) assert.equal(reversed(mesh.geometry), 0);
  }
});

test("every side of a house holds a whole number of bays, so no window meets a corner", () => {
  const { walls } = buildBuildings([house([0, 0, 13.3, 0, 13.3, 9.1, 0, 9.1])], null);
  const uv = walls[0]!.geometry.getAttribute("aM").array;
  const info = walls[0]!.geometry.getAttribute("aInfo").array;
  for (let q = 0; q < uv.length / 8; q++) {
    const bay = bayWidth(info[q * 12 + 1]!, info[q * 12 + 2]!);
    const bays = Math.abs(uv[q * 8 + 2]! - uv[q * 8]!) / bay;
    assert.ok(Math.abs(bays - Math.round(bays)) < 1e-3, `lato ${q}: ${bays} campate`);
  }
});

test("streets: what is drawn follows the tags, and nothing is drawn where the plate knows better", () => {
  const town = streetOf(way({ highway: "residential" }), true)!;
  assert.deepEqual([town.road, town.laid.kind, town.laid.from], [true, "asfalto", "tipo"]);
  assert.ok(town.pavement > 0);
  assert.equal(streetOf(way({ highway: "residential" }), false)!.pavement, 0);
  assert.equal(streetOf(way({ highway: "residential", sidewalk: "no" }), true)!.pavement, 0);
  assert.equal(streetOf(way({ highway: "tertiary" }, undefined, 8), true)!.centre, "dashed");
  assert.equal(streetOf(way({ highway: "tertiary", oneway: "yes" }, undefined, 4), true)!.centre, "none");
  assert.equal(streetOf(way({ highway: "footway", footway: "crossing" }, undefined, 2), true)!.zebra, true);
  const kept: Record<string, string>[] = [{ highway: "track" }, { highway: "path" }, { highway: "residential", surface: "gravel" }, { highway: "primary", tunnel: "yes" }, { highway: "primary", bridge: "yes" }];
  for (const tags of kept) assert.equal(streetOf(way(tags), true), null);
});

test("a junction is where three road ends meet, not where a road was split in two", () => {
  const split = [way({ highway: "residential" }, [0, 0, 50, 0]), way({ highway: "residential" }, [50, 0, 100, 0])];
  assert.equal(junctions(split).length, 0);
  assert.equal(junctions([...split, way({ highway: "service" }, [50, 0, 50, 40])]).length, 1);
});

test("the map's word names the paving, and a word for no paving names none", () => {
  const cases: [string, boolean, string | null][] = [["sett", true, "selciato"], ["cobblestone:flattened", true, "selciato"], ["unhewn_cobblestone", false, "ciottoli"], ["paving_stones", true, "masselli"], ["paving_stones", false, "lastre"], ["concrete:plates", true, "cemento"], ["fine_gravel", false, "ghiaia"], ["paved", true, null], ["metal_grid", false, null]];
  for (const [tag, driven, kind] of cases) assert.equal(pavingNamed(tag, driven), kind, tag);
  // Four bits are all the mask has for the number of a layer.
  for (const layer of GROUND_LAYERS) assert.ok(layerCode(layer.id) > 0 && layerCode(layer.id) < 16);
});

test("a silent street asks its own name, then whom it meets, then the box; what is written is never overruled", () => {
  const written = way({ highway: "residential", name: "Via A", surface: "sett" }, [0, 0, 50, 0]);
  const sameName = way({ highway: "residential", name: "Via A" }, [300, 0, 350, 0]);
  const met = way({ highway: "service" }, [50, 0, 50, 40]);
  const alone = way({ highway: "residential" }, [900, 0, 950, 0]);
  const footway = way({ highway: "footway" }, [50, 0, 60, 0]);
  const metal = way({ highway: "residential", name: "Via A", surface: "metal" }, [50, 0, 70, 0]);
  const read = readPavings([written, sameName, met, alone, footway, metal]);
  assert.deepEqual(read.get(written), { kind: "selciato", from: "mappa" });
  assert.deepEqual(read.get(sameName), { kind: "selciato", from: "vicini" });
  assert.deepEqual(read.get(met), { kind: "selciato", from: "vicini" });
  for (const line of [alone, footway, metal]) assert.equal(read.has(line), false);
  const many = Array.from({ length: 10 }, (_, i) => way({ highway: "residential", surface: i < 8 ? "sett" : "asphalt" }, [i * 100, 500, i * 100 + 50, 500]));
  assert.deepEqual(readPavings([...many, alone]).get(alone), { kind: "selciato", from: "zona" });
});

test("underfoot: the carriageway lies over the pavement, the pavement over the square", () => {
  const street = way({ highway: "residential", surface: "sett", "sidewalk:both:surface": "asphalt" }, [0, 0, 100, 0], 6);
  const square = { id: "q", tags: { place: "square", surface: "paving_stones" }, rings: [[-20, -30, 120, -30, 120, 30, -20, 30]] };
  assert.equal(pavedArea({ ...square, tags: { place: "square" } }), null);
  const map = pavingMap([street], [square], true);
  assert.deepEqual([map.at(50, 1)?.kind, map.at(50, 4)?.kind, map.at(50, 20)?.kind, map.at(50, 80)], ["selciato", "asfalto", "lastre", null]);
  assert.equal(map.at(50, 4)?.part, "marciapiede");
});
