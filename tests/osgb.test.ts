import assert from "node:assert/strict";
import { test } from "node:test";
import { britishGrid, type Shifts } from "../server/osgb.ts";

/** Sixteen nodes of OSTN15 around Caister, Norfolk (Ordnance Survey, through the PROJ project). */
const caister: Shifts = {
  lon0: 1.7,
  lat0: 52 + 2 / 3,
  dLon: 1 / 60,
  dLat: 1 / 120,
  cols: 4,
  rows: 4,
  lat: [1.563695, 1.565203, 1.566521, 1.567801, 1.567145, 1.568729, 1.569864, 1.570898, 1.57022, 1.571429, 1.572671, 1.573617, 1.572561, 1.573814, 1.575356, 1.576314],
  lon: [-6.64085, -6.64794, -6.65549, -6.663113, -6.639198, -6.646276, -6.653782, -6.661526, -6.637722, -6.644823, -6.652313, -6.660005, -6.636344, -6.643433, -6.650836, -6.658572],
};

test("le coordinate britanniche riproducono l'esempio ufficiale dell'Ordnance Survey", () => {
  // Caister water tower, from "A guide to coordinate systems in Great Britain": the usual formula misses it by 3.4 m.
  const [east, north] = britishGrid(caister)([1 + 42 / 60 + 57.8663 / 3600, 52 + 39 / 60 + 28.8282 / 3600]);
  assert.ok(Math.hypot(east - 651409.804, north - 313177.45) < 0.01, `${east} ${north}`);
});
