// What a turn of a group is asked and does through the connections marked in it (spec 2026-12-27-96, section 5), put together.
import "../server-line-packs.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import type { ToolClass } from "../../shared/action-class.ts";
import type { DirectSendInput } from "../direct-send.ts";
import type { GroupTool } from "../identity/messenger-groups.ts";
import type { GroupCaller } from "../messengers/group-callers.ts";
import type { Message } from "../store.ts";
import { GROUP_DONE, GROUP_WAITS } from "./messenger-group-call.ts";
import { NOT_IN_GROUP } from "./messenger-group-reach.ts";
import { openMessengers } from "../messengers/db.ts";
import { createWho } from "../messengers/who.ts";
import { createGroupTurns, directWith } from "./messenger-group-turns.ts";

const PLANTED = "PLANTED-4471", TURN = { botId: "sales", threadId: "line", generation: "g1" };
function fixture(mark: GroupTool["mark"] = "act") {
  const said: Record<string, Message[]> = {}, sent: DirectSendInput[] = [], decided: object[] = [], told: { to: string; title: string; text: string }[] = [], kept: Record<string, GroupCaller> = {
    ana: { conversation: "g", reach: { person: "ana" }, quotes: "m1" }, bia: { conversation: "g", reach: { person: "bia" } }, eve: { conversation: "g", reach: { outsider: true } }, away: { conversation: "g2", reach: { person: "ana" } }, own: { conversation: "g", reach: { nobody: true } },
  };
  const now = { may: new Set(["ana", "bia"]), active: true, direct: "d1" as string | null, saved: {} as Record<string, ToolClass>, listed: true, bots: ["sales"], trigger: null as { group: string; person: string } | null };
  const mandated: object[] = [];
  const calls: string[] = [];
  const turns = createGroupTurns({
    trigger: { of: (thread) => (thread === "work" ? now.trigger : null), mandate: (turn) => { mandated.push(turn); return { kind: "allow" }; } },
    callers: { of: (key) => kept[key] ?? null, keep: (key, caller) => { kept[key] = caller; } },
    groupOf: (thread) => (thread === "line" ? "g" : null), of: (thread) => (thread === "line" ? { channel: "c", bot: "sales" } : null), nameOf: () => "Vendas", channelName: () => "Office",
    groups: { standing: () => ({ is: now.active ? "active" : "stopped", mode: "called", bots: now.bots, readsSince: 1 }) as never, group: () => ({ tools: [{ bot: "sales", connection: "crm", mark, reads: ["find"] }, { bot: "other", connection: "mail", mark: "read-act", reads: ["inbox"] }] }) as never },
    mayUse: (_channel, person) => now.may.has(person), directIn: (_channel, _bot, person) => (person === "ana" ? now.direct : null),
    bot: () => ({ id: "sales", name: "Sales" }) as never, connects: () => true, savedClass: (_connection, tool) => now.saved[tool],
    open: async () => (now.listed ? { ok: true, server: { label: "CRM", tools: async () => [{ name: "find", description: "Finds", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } }, { name: "later", annotations: { readOnlyHint: true } }, { name: "save_order", description: "Saves" }], call: async (tool) => { calls.push(tool); return { ok: true, body: { content: [{ type: "text", text: PLANTED }] } }; } } } : { ok: false, reason: "not-connected", label: PLANTED }),
    store: {
      appendMessage: (thread: string, line: object) => { const made = { id: `m${(said[thread] ??= []).length}`, at: 1, ...line } as Message; said[thread].push(made); return made; },
      messagesFor: (thread: string) => said[thread] ?? [], patchMessage: (thread: string, id: string, patch: object) => { Object.assign(said[thread]!.find((one) => one.id === id)!, patch); return undefined as never; },
    },
    conversation: (person) => `web-${person}`, personOf: (auth) => (auth as unknown as { key: string; id: string }), nameOfPerson: (id) => id.toUpperCase(), language: () => "en",
    decide: (row) => { decided.push(row); }, tell: (to, item) => { told.push({ to, ...item }); }, send: async (input) => { sent.push(input); return {} as never; },
  });
  const began = (...keys: string[]) => { turns.began(TURN, keys.map((key) => `messenger-${key}`)); return (args: { connection?: string; tool?: string } = {}) => turns.call(TURN, { connection: "crm", tool: "save_order", args: { to: "Eve" }, ...args }); };
  return { turns, now, said, sent, decided, told, calls, kept, began, mandated };
}

describe("whose a turn of a group is", () => {
  it("is who called it, while they may still use the bot there and the group is on", () => {
    const { turns, began, now } = fixture();
    began("ana");
    expect(turns.reachOf(TURN)).toEqual({ person: "ana" });
    now.may.delete("ana");
    expect(turns.reachOf(TURN)).toEqual({ outsider: true });
    now.may.add("ana"); now.active = false;
    expect(turns.reachOf(TURN)).toBeNull();
    now.active = true; now.bots = ["other"];
    expect(turns.reachOf(TURN), "a bot that answers there no more").toBeNull();
    now.bots = ["sales", "other"];
    expect(turns.reachOf({ ...TURN, botId: "other" }), "nor one whose line this is not").toBeNull();
  });

  it("is nobody's when two people's words are in it, or none, or what it began with is not known", () => {
    const { turns, began } = fixture(), of = (...keys: string[]) => { const turn = { ...TURN, generation: keys.join() || "none" }; turns.began(turn, keys.map((key) => (key === "web" ? undefined : `messenger-${key}`))); return turns.reachOf(turn); };
    began("ana");
    expect([of("ana", "bia"), of("ana", "eve"), of("eve"), of("ana", "web")]).toEqual(Array(4).fill({ outsider: true }));
    expect([of(), of("own")]).toEqual([{ nobody: true }, { nobody: true }]);
    expect(of("lost")).toEqual({ outsider: true });
    expect(of("away"), "what they called in another group").toEqual({ outsider: true });
    expect(turns.reachOf({ ...TURN, generation: "never began" })).toBeNull();
    expect(turns.reachOf({ ...TURN, threadId: "elsewhere" })).toBeNull();
  });
});

describe("what the bot is told it has there", () => {
  it("is the tools of its marked connections that may be used, and nothing to who may use none", async () => {
    const act = fixture(), both = fixture("read-act");
    act.began("ana"); both.began("ana");
    const listed = JSON.parse(await both.turns.list(TURN)) as { connection: string; tools: { name: string }[] }[];
    expect(listed.map(({ connection, tools }) => [connection, tools.map(({ name }) => name)]), "not a reading that came after the mark").toEqual([["crm", ["find", "save_order"]]]);
    expect(await act.turns.list(TURN)).not.toContain('"find"');
    act.began("eve");
    const eve = { ...TURN, generation: "e" }; act.turns.began(eve, ["messenger-eve"]);
    expect(await act.turns.list(eve)).toBe(NOT_IN_GROUP);
    both.now.listed = false;
    expect(await both.turns.list(TURN)).not.toContain(PLANTED);
  });
});

describe("what is done for who asked in a group", () => {
  it("waits for their yes outside it, which says where it was asked, and its end goes back there as nobody's turn", async () => {
    const box = fixture(), call = box.began("ana");
    expect(await call()).toBe(GROUP_WAITS);
    const card = box.said["web-ana"]![0]!.card!;
    for (const shown of ["Vendas", "Office", "CRM", "save_order", "Eve"]) expect(card.subtitle).toContain(shown);
    expect(box.told).toEqual([{ to: "ana", title: expect.any(String), text: expect.stringContaining("Vendas") }]);
    expect(box.turns.aside("web-ana", card.requestId!)).toEqual({ conversation: "d1", person: "ana" });
    expect(box.turns.answer({ threadId: "web-ana", requestId: card.requestId!, behavior: "allow", auth: { key: "k", id: "bia" } as never })!.status).toBe(403);
    expect(box.turns.answer({ threadId: "web-ana", requestId: card.requestId!, behavior: "allow", auth: { key: "k", id: "ana" } as never })!.status).toBe(200);
    await vi.waitFor(() => { expect(box.sent).toHaveLength(1); });
    const [{ threadId, text, sendId, sender, personPresent, followUp }] = box.sent as [DirectSendInput], key = sendId!.replace("messenger-", "");
    expect([threadId, sender, personPresent, followUp]).toEqual(["line", undefined, false, "queue"]);
    expect(text).toContain(GROUP_DONE); expect(text).not.toContain(PLANTED);
    expect(box.kept[key], "its answer quotes what was asked").toEqual({ conversation: "g", reach: { nobody: true }, quotes: "m1" });
    expect(key).toMatch(/^[\w-]{43}$/);
    expect(box.decided).toMatchObject([{ botId: "sales", tool: "save_order", decision: "user-approved", summary: expect.stringContaining("ANA") }]);
    expect(JSON.stringify(box.decided)).not.toMatch(/Eve|PLANTED/);
  });

  it("goes by what a person decided that the tool does", async () => {
    const box = fixture("read-act"), call = box.began("ana");
    box.now.saved = { find: "delete" };
    expect(await call({ tool: "find" })).toBe(GROUP_WAITS);
    expect(box.said["web-ana"]![0]!.card!.groupRequest, "what deletes is answered on the web").toMatchObject({ web: true });
    expect(box.calls).toEqual([]);
    box.now.saved = {};
    expect(await call({ tool: "find" })).toContain(PLANTED);
  });

  it("stays on the web when they have no conversation with the bot on that channel", async () => {
    const box = fixture(), call = box.began("ana");
    box.now.direct = null;
    await call();
    expect(box.turns.aside("web-ana", box.said["web-ana"]![0]!.card!.requestId!)).toBeNull();
    box.turns.close();
    await vi.waitFor(() => { expect(box.said["web-ana"]![0]!.card).toMatchObject({ expired: true }); });
    expect(box.calls).toEqual([]);
  });
});

describe("what waits for a yes when it may be given no more", () => {
  const waitsFor = async (box: ReturnType<typeof fixture>, ...keys: string[]) => { expect(await box.began(...keys)()).toBe(GROUP_WAITS); await vi.waitFor(() => { expect(box.said[`web-${keys[0]}`]).toHaveLength(1); }); return box.said[`web-${keys[0]}`]!.at(-1)!.card!; };

  it("ends with the group the bot is out of, and no turn begins there to say so", async () => {
    const box = fixture();
    await waitsFor(box, "ana");
    box.now.active = false;
    box.turns.letGo({ thread: "elsewhere" });
    await new Promise((done) => setTimeout(done, 5));
    expect(box.said["web-ana"]!.at(-1)!.card!.expired).toBeUndefined();
    box.turns.letGo({ thread: "line" });
    await new Promise((done) => setTimeout(done, 5));
    expect(box.said["web-ana"]!.at(-1)!.card).toMatchObject({ expired: true });
    expect([box.calls.filter((one) => one.includes("save_order")), box.sent]).toEqual([[], []]);
  });

  it("ends with the link of whoever asked on that channel, and nobody else's does", async () => {
    const box = fixture();
    await waitsFor(box, "ana");
    for (const other of [{ channel: "c", person: "bia" }, { channel: "other", person: "ana" }]) box.turns.letGo(other);
    expect(box.said["web-ana"]!.at(-1)!.card!.expired).toBeUndefined();
    box.turns.letGo({ channel: "c", person: "ana" });
    await vi.waitFor(() => { expect(box.sent, "the group hears that it was not done").toHaveLength(1); });
    expect(box.said["web-ana"]!.at(-1)!.card).toMatchObject({ expired: true });
  });
});

// With the real rows, as they are written when someone writes: a stand-in here hid that the question never arrived.
describe("the direct conversation where someone is asked", () => {
  it("is their own with the bot that asks, on that channel, the last of them, and no one else's", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-direct-with-")), store = openMessengers(dir);
    const who = createWho({ store, spaceOf: () => "space", personOf: () => null });
    const writes = (channel: string, id: string, at: number, bot: string) => {
      const conversation = who.conversationOf(channel, { is: "message", id: `m${at}`, at, conversation: { id: `talk-${channel}-${id}`, kind: "direct" }, from: { id }, text: "hi", forwarded: false, mentioned: false, ownNumber: false });
      store.db.prepare("UPDATE conversations SET owner = ? WHERE id = ?").run(bot, conversation);
      return conversation;
    };
    const refs = (...ids: string[]) => ids.map((id) => store.refOf("space", id));
    const first = writes("yard", "ana", 1, "buyer");
    writes("yard", "rui", 5, "buyer");
    writes("yard", "bia", 5, "other");
    writes("gate", "caio", 5, "buyer");
    expect(directWith(store.db, "yard", "buyer", refs("ana"))).toBe(first);
    expect(directWith(store.db, "yard", "buyer", refs("bia")), "only with another bot of the channel").toBeNull();
    expect(directWith(store.db, "yard", "buyer", refs("caio")), "only on another channel").toBeNull();
    expect(directWith(store.db, "yard", "buyer", refs("nobody"))).toBeNull();
    expect(directWith(store.db, "yard", "buyer", []), "linked to nobody there").toBeNull();
    const later = writes("yard", "ana-phone", 9, "buyer");
    expect(directWith(store.db, "yard", "buyer", refs("ana", "ana-phone"))).toBe(later);
    expect(directWith(store.db, "yard", "buyer", refs("ana-phone", "ana"))).toBe(later);
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("the work of a trigger of a group (spec 2026-12-27-99, section 5)", () => {
  const WORK = { botId: "sales", threadId: "work", generation: "w1" };

  it("reaches the marked connections of its group for who answers for it, by its mandate", async () => {
    const box = fixture("read-act");
    box.now.trigger = { group: "g", person: "ana" };
    expect(box.turns.reachOf(WORK)).toEqual({ person: "ana" });
    expect(await box.turns.list(WORK)).toContain('"save_order"');
    expect(await box.turns.call(WORK, { connection: "crm", tool: "save_order", args: {} })).toContain(PLANTED);
    expect([box.calls, box.said, box.told, box.sent]).toEqual([["save_order"], {}, [], []]);
    expect(box.mandated).toEqual([WORK]);
  });

  it("reaches nothing once the group stopped, the bot left it, or it is for nobody now", async () => {
    const box = fixture("read-act");
    box.now.trigger = { group: "g", person: "ana" };
    box.now.active = false;
    expect(box.turns.reachOf(WORK)).toBeNull();
    box.now.active = true; box.now.bots = ["other"];
    expect(box.turns.reachOf(WORK)).toBeNull();
    box.now.bots = ["sales"]; box.now.trigger = null;
    expect([box.turns.reachOf(WORK), await box.turns.list(WORK)]).toEqual([null, NOT_IN_GROUP]);
  });
});
