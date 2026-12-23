import assert from "node:assert/strict";
import { test } from "node:test";
import { FOUND_NEEDED } from "../src/vision/stereo.ts";
import { N, photograph, speckle, withSewn } from "./town.ts";

test("una parte che i tetti non confermano fa trattare la ripresa intera", () => {
  const noise = speckle(77, N, N);
  const a = photograph([0.32, -0.12], [1.5, 0.5], "2018-07-01", 11, 31);
  const found = withSewn(Uint8Array.from(a, (v, k) => (k % N < N / 2 ? v : 120 + noise[k]!)), ["2018-07-01", "2018-04-20"]);
  const rows = found.plates.filter((row) => row.key === "cucita");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.part, undefined);
  assert.ok(rows[0]!.found < FOUND_NEEDED);
});
