// What the Admin says of an operation that has a Cloud down, as it is read (cloud-operation.mjs).
import assert from "node:assert/strict";
import test from "node:test";

import { parseCloudOperation } from "./cloud-operation.mjs";

const UPDATE = { kind: "update", since: 1_000_000, until: 2_080_000, expectedAt: 1_180_000 };

test("an operation is read whole or not at all; a malformed estimate is left out; a kind this app doesn't know is kept", () => {
  assert.deepEqual(parseCloudOperation(UPDATE), UPDATE);
  assert.deepEqual(parseCloudOperation({ ...UPDATE, expectedAt: "soon", backup: true, bigger: "yes", label: "its move to Hetzner" }),
    { kind: "update", since: 1_000_000, until: 2_080_000, backup: true }, "never the Admin's label, only fixed fields");
  assert.deepEqual(parseCloudOperation({ kind: "teleport", since: 5, until: 9 }), { kind: "teleport", since: 5, until: 9 });
  for (const bad of [null, [], { ...UPDATE, kind: "<b>" }, { ...UPDATE, kind: 3 }, { ...UPDATE, since: 0 }, { ...UPDATE, until: 1.5 }, { kind: "update" }]) assert.equal(parseCloudOperation(bad), null);
});

test("a rollback is its own kind", () => {
  assert.deepEqual(parseCloudOperation({ kind: "rollback", since: 5, until: 9, expectedAt: 7 }), { kind: "rollback", since: 5, until: 9, expectedAt: 7 });
});
