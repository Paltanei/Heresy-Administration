// npm test: document store against a throwaway local database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = mkdtempSync(join(tmpdir(), "registre-test-"));
const { applyOps, changes } = await import("../lib/docs.js");

test("update merges nested objects and replaces arrays", async () => {
  await applyOps([{ op: "set", c: "lootRaids", id: "r1", data: { counts: { a: 1 }, players: ["a", "b"] } }]);
  await Promise.all([
    applyOps([{ op: "update", c: "lootRaids", id: "r1", data: { counts: { b: 2 } } }]),
    applyOps([{ op: "update", c: "lootRaids", id: "r1", data: { counts: { a: 3 }, players: ["a"] } }]),
  ]);
  const { docs } = await changes(["lootRaids"], 0);
  assert.deepEqual(docs.at(-1).data, { counts: { a: 3, b: 2 }, players: ["a"] });
});

test("add creates ids, delete leaves a tombstone in the change feed", async () => {
  const [r] = await applyOps([{ op: "add", c: "rosters", data: { name: "R" } }]);
  assert.match(r.id, /^[a-z0-9]{20}$/);
  const { rev } = await changes(["rosters"], 0);
  await applyOps([{ op: "delete", c: "rosters", id: r.id }]);
  const after = await changes(["rosters"], rev);
  assert.deepEqual(after.docs.map(d => [d.id, d.deleted]), [[r.id, true]]);
});

test("unknown collections and bad ids are refused", async () => {
  await assert.rejects(applyOps([{ op: "set", c: "users", id: "x", data: {} }]), { code: "bad_collection" });
  await assert.rejects(applyOps([{ op: "set", c: "members", id: "../x", data: {} }]), { code: "bad_id" });
  await assert.rejects(applyOps([{ op: "update", c: "members", id: "nope", data: { a: 1 } }]), { code: "not_found" });
});
