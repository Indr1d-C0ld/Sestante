import assert from "node:assert/strict";
import { test } from "node:test";
import { mayStop } from "../server/service.ts";

test("only Sestante's own page turns the service off, and only where it is on demand", () => {
  const own = { host: "localhost:4173", "x-sestante": "spegni" };
  assert.ok(mayStop(true, own));
  assert.ok(!mayStop(false, own));
  assert.ok(!mayStop(true, { host: "localhost:4173" }));
  assert.ok(!mayStop(true, { ...own, host: "altro.example:4173" }));
  assert.ok(!mayStop(true, { ...own, host: "localhost.example" }));
});
