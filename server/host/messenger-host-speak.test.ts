// The way out that the work of a trigger has to its group is the group's own, with its mode, pause and ceiling
// (spec 2026-12-27-96, section 8). No server reaches it while no trigger of a group turns on, so it is asked here.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { createMessengerHost, type MessengerHostDeps } from "./messenger-host.ts";
import type { TriggerHostDeps } from "./messenger-trigger-host.ts";

const given = vi.hoisted(() => ({ speech: undefined as unknown }));
vi.mock("./messenger-group.ts", async (original) => {
  const real = await original<typeof import("./messenger-group.ts")>();
  return { ...real, createMessengerGroup: (deps: Parameters<typeof real.createMessengerGroup>[0]) => ({ ...real.createMessengerGroup(deps), groupOf: (threadId: string) => (threadId === "of-a-group" ? "group-1" : null) }) };
});
vi.mock("./messenger-trigger-host.ts", async (original) => {
  const real = await original<typeof import("./messenger-trigger-host.ts")>();
  return { createTriggerHost: (deps: TriggerHostDeps) => { given.speech = deps.speech; return real.createTriggerHost(deps); } };
});
afterEach(() => { vi.restoreAllMocks(); });

it("has what a trigger says in its group asked of the group, which refuses one that does not speak first", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-speak-"));
  const host = createMessengerHost({
    dataDir, publicUrl: () => null, store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({ over() {}, tellOnce() {} }),
    identity: { org: { transaction: (work: () => unknown) => work() }, people: { byKey: () => null }, serverName: () => "s", messengerPeople: () => ({ openRenames: () => [], expireRenames: () => [] }),
      messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] },
      messengerGroups: { judgeWith() {}, standing: () => null, group: () => null },
      messengers: { judgeWith() {}, channel: () => null, channels: () => [] } },
  } as unknown as MessengerHostDeps);
  const speech = given.speech as NonNullable<TriggerHostDeps["speech"]>;
  // With no way out given to it, a trigger answers "unknown"; the group's own says why.
  expect(speech.speak!("group-1", "bot", "On it.")).toEqual({ ok: false, why: "mode", afterMs: null });
  await host.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

// A voice note asks the host for its words (server/index.ts), and the host asks the group.
it("has what is heard in the conversation of a group carry no address of this server", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-heard-"));
  const host = createMessengerHost({
    dataDir, publicUrl: () => "https://dmz.example.test", store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({ over() {}, tellOnce() {} }),
    identity: { org: { transaction: (work: () => unknown) => work() }, people: { byKey: () => null }, serverName: () => "s", messengerPeople: () => ({ openRenames: () => [], expireRenames: () => [] }),
      messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] },
      messengerGroups: { judgeWith() {}, standing: () => null, group: () => null },
      messengers: { judgeWith() {}, channel: () => null, channels: () => [] } },
  } as unknown as MessengerHostDeps);
  const said = "At https://dmz.example.test/a";
  expect(host.heard("of-a-group", said)).not.toContain("dmz.example.test");
  expect(host.heard("elsewhere", said)).toBe(said);
  await host.stop();
  rmSync(dataDir, { recursive: true, force: true });
});
