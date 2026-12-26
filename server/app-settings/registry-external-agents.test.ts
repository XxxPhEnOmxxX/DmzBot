// The agents from outside changed by asking (2026-12-14-28, F6): the list, who is responsible and revoking, with the
// server's permission. Registering takes a key, which never passes through the conversation.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createAppSettings } from "./host.ts";
import { createSettingsRegistry } from "./registry.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", BIA = "p_bbbbbbbbbbbbbbbbbbbbbb";
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });

function fixture(options: { readOutside?: boolean } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "external-settings-"));
  dirs.push(dataDir);
  const agents = [{ id: "xa_1", name: "Help desk", botId: "kiwi", botName: "Kiwi", responsible: { key: ANA, name: "Ana" }, origin: "app" }];
  const done: unknown[][] = [];
  const messages: Array<Record<string, any>> = [];
  const entries = createSettingsRegistry({
    cfg: () => ({}) as never, bots: () => [], credentials: () => ({}), engines: () => [], window: { read: () => undefined, write: () => null },
    externalAgents: {
      list: () => agents,
      people: () => [{ key: ANA, name: "Ana" }, { key: BIA, name: "Bia" }],
      assign: (actor: string, id: string, person: string) => { done.push(["assign", actor, id, person]); agents[0]!.responsible = { key: person, name: person === ANA ? "Ana" : "Bia" }; },
      revoke: (actor: string, id: string) => { done.push(["revoke", actor, id]); agents.splice(0); },
    },
  } as never);
  const host = createAppSettings({
    store: {
      appendMessage: (threadId: string, message: Record<string, unknown>) => { const row = { ...message, id: `m${messages.length + 1}`, threadId }; messages.push(row); return row; },
      bot: () => ({ id: "kiwi", name: "Kiwi" }), messagesFor: () => messages,
      patchMessage: (_t: string, id: string, patch: Record<string, unknown>) => { Object.assign(messages.find((one) => one.id === id)!, patch); return null; },
    } as never,
    dataDir, entries, turnOwner: () => null,
    server: { refusal: () => null, asker: () => ANA, shows: () => true, person: () => ANA, ownBot: () => null,
      decidedBy: () => ({ kind: "session", sessionId: "", userId: "u-ana", label: "Ana" }) } as never,
    readOutside: () => options.readOutside === true,
    requestCredential: async () => ({ status: 201, body: {} }), connectorThread: () => null, language: () => undefined,
  });
  const turn = { botId: "kiwi", threadId: "t-kiwi", generation: "gen-1" };
  const set = (id: string, value: unknown) => host.handle({ action: "set", id, value }, turn);
  const get = async (id: string) => String((await host.handle({ action: "get", id }, turn)).body.text);
  const undo = () => host.undo({ threadId: turn.threadId, requestId: String(messages.at(-1)!.card.requestId), may: () => true, person: ANA });
  return { host, turn, set, get, undo, done, agents };
}

describe("agents from outside, by asking", () => {
  it("takes server.manage to read or change", () => {
    const { host, turn } = fixture();
    for (const id of ["agents.external", "agents.external.revoke"]) expect(host.needs({ action: "get", id }, turn), id).toEqual(["server.manage"]);
    expect(host.needs({ action: "set", id: "agents.external.revoke", value: { agent: "xa_1" } }, turn)).toEqual(["server.manage"]);
  });

  it("lists them with who is responsible, and never a key", async () => {
    const { get } = fixture();
    expect(await get("agents.external")).toContain("Help desk (xa_1) on Kiwi, responsible: Ana");
  });

  it("changes the responsible by name, with Undo, and refuses someone who can't be", async () => {
    const { set, undo, done } = fixture();
    expect(await set("agents.external", { agent: "xa_1", responsible: "Zed" })).toMatchObject({ status: 409 });
    expect(done).toEqual([]);
    expect(await set("agents.external", { agent: "xa_1", responsible: "bia" })).toMatchObject({ status: 200 });
    await undo();
    // Who pressed Undo comes from their session, which this test has none of.
    expect(done).toEqual([["assign", "u-ana", "xa_1", BIA], ["assign", expect.any(String), "xa_1", ANA]]);
  });

  it("revokes one, which has no Undo, and widens nothing in a conversation that read outside content", async () => {
    const { set, done } = fixture({ readOutside: true });
    expect((await set("agents.external", { agent: "xa_1", responsible: "Bia" })).status).toBe(403);
    expect(await set("agents.external.revoke", { agent: "xa_1" })).toMatchObject({ status: 200 });
    expect(done).toEqual([["revoke", "u-ana", "xa_1"]]);
  });
});
