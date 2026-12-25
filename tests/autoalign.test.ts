import assert from "node:assert/strict";
import { test } from "node:test";
import type { FieldSpec, PlatePose, PlateVersion, StereoSummary } from "../src/core/types.ts";
import { comesIn, gainOf, shouldMeasure } from "../src/field/autoAlign.ts";

const pose = (x: number, z: number, source: PlatePose["source"] = "parallasse"): PlatePose => ({ x, z, leanX: 0.1, leanZ: 0, source, detail: "", at: "", shot: "2025-05-30|WV02" });
const spec: FieldSpec = { id: "a", name: "a", bbox: { n: 1, s: 0, e: 1, w: 0 }, zoom: 18, plate: { kind: "wayback", release: 7, published: "", capture: { date: "2025-05-30", sensor: "WV02" } as never } };

test("le riprese si confrontano da sole una volta sola, e mai dopo una scelta", () => {
  assert.equal(shouldMeasure({ spec }, true), true);
  assert.equal(shouldMeasure({ spec }, false), false);
  assert.equal(shouldMeasure({ spec, stereo: {} as StereoSummary }, true), false);
  assert.equal(shouldMeasure({ spec, alignment: "deciso" }, true), false);
  assert.equal(shouldMeasure({ spec: { ...spec, poses: { "wayback:7": pose(1, 1, "LiDAR") } } }, true), false);
});

test("si propone solo se il suolo della ripresa aperta si sposta davvero", () => {
  const frame = { x: 1, z: 1 };
  assert.equal(gainOf({ spec }, { "wayback:7": pose(4, 5) }, frame), 5);
  assert.equal(gainOf({ spec }, { "wayback:7": pose(1.3, 1.4) }, frame), null);
  // Resting on the roofs, or never compared: the world in use would gain nothing.
  assert.equal(gainOf({ spec }, { "wayback:7": pose(4, 5, "tetti") }, frame), null);
  assert.equal(gainOf({ spec }, { "wayback:9": { ...pose(4, 5), shot: "2020-01-01|GE01" } }, frame), null);
  // The same photograph under another release does.
  assert.equal(gainOf({ spec }, { "wayback:9": pose(4, 5) }, frame), 5);
  assert.equal(gainOf({ spec: { ...spec, poses: { "wayback:7": pose(4, 5) } } }, { "wayback:7": pose(9, 9) }, frame), null);
});

test("se la ripresa aperta non è fra quelle a confronto, la misura non parte", () => {
  const row = (release: number, date: string, sensor: string) => ({ release, published: "", capture: { date, sensor } }) as PlateVersion;
  assert.equal(comesIn({ spec }, [row(7, "2020-01-01", "GE01")]), true);
  assert.equal(comesIn({ spec }, [row(9, "2025-05-30", "WV02")]), true);
  assert.equal(comesIn({ spec }, [row(9, "2024-05-30", "WV02")]), false);
  assert.equal(comesIn({ spec: { ...spec, plate: { kind: "tiles", source: "esri", label: "", attribution: "" } } }, [row(7, "2025-05-30", "WV02")]), false);
});
