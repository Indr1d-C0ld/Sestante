import assert from "node:assert/strict";
import { test } from "node:test";
import { fillCaptures, pending, type VersionRow } from "../server/versions.ts";
import type { Capture } from "../src/core/types.ts";

const row = (release: number, more: Partial<VersionRow> = {}): VersionRow => ({ release, published: "2024-01-01", oldest: "2024-01-01", count: 1, capture: null, ...more });
const shot = (date: string) => ({ date, sensor: "WV02" }) as Capture;

test("una data che Esri non dà si richiede, e resta aperta se tace ancora", async () => {
  const asked: number[] = [];
  const rows = await fillCaptures([row(1), row(2), row(3), row(4)], async (release) => {
    asked.push(release);
    if (release === 1) return shot("2024-05-01");
    if (release === 2) return asked.filter((r) => r === 2).length === 1 ? undefined : shot("2023-05-01");
    if (release === 3) throw new Error("tempo scaduto");
    return null;
  });
  assert.deepEqual(asked.toSorted(), [1, 2, 2, 3, 3, 4]);
  assert.deepEqual(rows.map((r) => r.capture?.date ?? null), ["2024-05-01", "2023-05-01", null, null]);
  assert.deepEqual(rows.map(pending), [false, false, true, false]);
  assert.equal("unanswered" in rows[1]!, false);
});

test("di un elenco salvato si richiede solo ciò che manca, anche se è di prima", async () => {
  const asked: number[] = [];
  const kept = [row(1, { capture: shot("2024-05-01") }), row(2), row(3, { unanswered: false }), row(4, { unanswered: true })];
  await fillCaptures(kept, async (release) => (asked.push(release), null), { rounds: 1 });
  assert.deepEqual(asked, [2, 4]);
  assert.equal(kept[1]!.unanswered, undefined);
});
