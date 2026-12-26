import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createProviderRefusals, KEY_REFUSALS_TO_STOP, type ProviderRefusalsDeps } from "./provider-refusals.ts";

const declaration = { keyEnv: "KIMI_MODEL_API_KEY", header: "authorization", baseUrlEnv: "KIMI_MODEL_BASE_URL", baseUrl: "https://models.example.com/v1", models: ["any-model"] };

let dir: string;
let told: Array<[string, string]>;
let keys: Set<string>;
let boxed: boolean;
let signedIn: boolean;
const instances = {
  declared: { driver: "kimiAgent", config: { declaration } },
  cli: { driver: "claudeAgent", environment: {} },
  keyed: { driver: "claudeAgent", environment: { ANTHROPIC_API_KEY: "planted" } },
};
const deps = (): ProviderRefusalsDeps => ({
  file: join(dir, "providers", "provider-refusals.json"),
  instances: () => instances,
  boxed: () => boxed,
  loginFilePresent: () => signedIn,
  keyState: (instanceId) => (keys.has(instanceId) ? "configured" : "missing"),
  tell: (instanceId, reason) => told.push([instanceId, reason]),
});

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "refusals-")); told = []; keys = new Set(["declared"]); boxed = true; signedIn = false; });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("a subscription the server holds", () => {
  const holding = () => createProviderRefusals({ ...deps(), serverSubscription: (instance) => instance.instanceId === "cli" && keys.has("cli") });

  it("is not refused, until the provider keeps refusing it", () => {
    keys.add("cli");
    const refusals = holding();
    expect(refusals.of("cli")).toBeNull();
    for (let turn = 1; turn <= KEY_REFUSALS_TO_STOP; turn++) {
      refusals.turnStarted(`t${turn}`);
      refusals.answered("cli", 401, `t${turn}`);
    }
    expect(refusals.of("cli")).toEqual({ reason: "key-refused", blocks: true });
    refusals.credentialChanged("cli");
    expect(refusals.of("cli")).toBeNull();
  });
});

describe("which AI is refused and why", () => {
  it("refuses a sign-in only inside the bots' sandbox", () => {
    const refusals = createProviderRefusals(deps());
    expect(refusals.of("cli")).toEqual({ reason: "login", blocks: true });
    expect(refusals.of("keyed")).toBeNull();
    boxed = false;
    expect(refusals.of("cli")).toBeNull();
  });

  it("runs a Claude on its key, unless a sign-in it would use is there", () => {
    const refusals = createProviderRefusals(deps());
    expect(refusals.of("keyed")).toBeNull();
    signedIn = true;
    expect(refusals.of("keyed")).toEqual({ reason: "login", blocks: true });
  });

  it("says when a sign-in file is all that keeps an AI the server could otherwise run", () => {
    signedIn = true;
    const refusals = createProviderRefusals({ ...deps(), loginFile: () => "~/.claude/.credentials.json" });
    // Before and after the token is saved, the file alone would still stop it.
    expect(refusals.of("cli")).toEqual({ reason: "login-file", blocks: true, path: "~/.claude/.credentials.json" });
    const held = createProviderRefusals({ ...deps(), loginFile: () => "~/.claude/.credentials.json", serverSubscription: () => true });
    expect(held.of("cli")).toEqual({ reason: "login-file", blocks: true, path: "~/.claude/.credentials.json" });
    signedIn = false;
    expect(held.of("cli"), "gone at the next read, with no restart").toBeNull();
    boxed = false;
    signedIn = true;
    expect(held.of("cli")).toBeNull();
  });

  it("refuses a declared provider without its key, sandbox or not", () => {
    const refusals = createProviderRefusals(deps());
    expect(refusals.of("declared")).toBeNull();
    keys.clear();
    boxed = false;
    expect(refusals.of("declared")).toEqual({ reason: "no-key", blocks: true });
  });

  it("says nothing about an instance it does not know", () => {
    expect(createProviderRefusals(deps()).of("gone")).toBeNull();
  });
});

describe("a key the provider answers 401 to", () => {
  it("is marked at once, tells once, and does not stop the AI", () => {
    const refusals = createProviderRefusals(deps());
    refusals.answered("declared", 401, "thread-a");
    expect(refusals.of("declared")).toEqual({ reason: "key-refused", blocks: false });
    expect(told).toEqual([["declared", "key-refused"]]);
  });

  it(`stops the AI after ${KEY_REFUSALS_TO_STOP} turns in a row, however often one turn tries`, () => {
    const refusals = createProviderRefusals(deps());
    for (let tries = 0; tries < 10; tries++) refusals.answered("declared", 401, "thread-a");
    expect(refusals.of("declared")?.blocks).toBe(false);
    refusals.turnStarted("thread-a");
    refusals.answered("declared", 401, "thread-a");
    refusals.answered("declared", 401, "thread-b");
    expect(KEY_REFUSALS_TO_STOP).toBe(3);
    expect(refusals.of("declared")).toEqual({ reason: "key-refused", blocks: true });
    expect(told).toHaveLength(1);
  });

  it("is cleared by a success, and another refusal is told again", () => {
    const refusals = createProviderRefusals(deps());
    refusals.answered("declared", 401, "thread-a");
    refusals.answered("declared", 200, "thread-a");
    expect(refusals.of("declared")).toBeNull();
    refusals.answered("declared", 401, "thread-a");
    expect(told).toHaveLength(2);
  });

  it("counts no other status, and nothing for a provider with no key saved", () => {
    const refusals = createProviderRefusals(deps());
    for (const status of [400, 403, 404, 429, 500]) refusals.answered("declared", status, "thread-a");
    expect(refusals.of("declared")).toBeNull();
    expect(told).toEqual([]);
  });

  it("is forgotten when someone saves or removes the key", () => {
    const refusals = createProviderRefusals(deps());
    for (const thread of ["a", "b", "c"]) refusals.answered("declared", 401, thread);
    refusals.credentialChanged("declared");
    expect(refusals.of("declared")).toBeNull();
  });
});

describe("one notice per change of state", () => {
  it("tells a removed key once, across turns and a restart, and again after it worked in between", () => {
    const first = createProviderRefusals(deps());
    keys.clear();
    first.credentialChanged("declared");
    first.report("declared");
    createProviderRefusals(deps()).report("declared");
    expect(told).toEqual([["declared", "no-key"]]);
    keys.add("declared");
    const again = createProviderRefusals(deps());
    again.credentialChanged("declared");
    keys.clear();
    again.credentialChanged("declared");
    expect(told).toHaveLength(2);
  });

  it("keeps the count of refused turns across a restart", () => {
    const first = createProviderRefusals(deps());
    first.answered("declared", 401, "a");
    first.answered("declared", 401, "b");
    const next = createProviderRefusals(deps());
    next.answered("declared", 401, "c");
    expect(next.of("declared")?.blocks).toBe(true);
    expect(told).toHaveLength(1);
  });

  it("says nothing while an AI is being set up or removed, only when a key is lost", () => {
    const refusals = createProviderRefusals(deps());
    keys.clear();
    refusals.declared("declared");
    expect(told).toEqual([]);
    refusals.forgotten("declared");
    expect(told).toEqual([]);
    refusals.report("declared");
    expect(told).toHaveLength(1);
  });

  it("does not tell a removal nobody had a key for before the AI was used", () => {
    keys.clear();
    createProviderRefusals(deps()).of("declared");
    expect(told).toEqual([]);
  });
});
