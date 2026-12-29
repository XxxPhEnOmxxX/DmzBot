import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { liveCardKind } from "../../shared/live-approval.ts";
import { simpleAsk } from "../messengers/answer-words.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { asNarrowed } from "../request-context.ts";
import type { Message } from "../store.ts";
import type { GroupAsk } from "./messenger-group-call.ts";
import { createGroupAsks } from "./messenger-group-asks.ts";
import "../server-line-packs.ts";

beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

const TURN = { botId: "sales", threadId: "group-line", generation: "1" };
const WHAT: GroupAsk = { person: "ana", connection: "crm", label: "CRM", tool: "save_order", cls: "write", args: { to: "Forn. Leste", amount: 40 } };

function fixture() {
  const lines: Record<string, Message[]> = {}, now = { direct: "ana-sales" as string | null }, told: string[] = [];
  const asks = createGroupAsks({
    store: {
      appendMessage: (thread: string, line: object) => { const made = { id: `m${(lines[thread] ??= []).length}`, at: Date.now(), ...line } as Message; lines[thread].push(made); return made; },
      messagesFor: (thread: string) => lines[thread] ?? [],
      patchMessage: (thread: string, id: string, patch: object) => { Object.assign(lines[thread]!.find((one) => one.id === id)!, patch); return undefined as never; },
    },
    personOf: (auth) => { const id = (auth as unknown as { is: string | null }).is; return id === null ? null : { key: personKeyOf(id), id }; },
    direct: () => now.direct, language: () => "en", posted: (person, group) => { told.push(`${person}: ${group}`); },
  });
  const ask = (more: Partial<GroupAsk> = {}) => {
    const ended: (boolean | "threw")[] = [];
    void asks.ask(TURN, { ...WHAT, ...more }).then((yes) => ended.push(yes), () => ended.push("threw"));
    return ended;
  };
  return { asks, ask, now, lines, told, card: (thread = "ana-sales") => lines[thread]?.at(-1)?.card, settle: (ms = 0) => vi.advanceTimersByTimeAsync(ms) };
}

describe("the yes of who asked in a group", () => {
  it("is asked in their own conversation with the bot, with where it goes and the values, and never in the group", async () => {
    const box = fixture();
    box.ask();
    await box.settle();
    expect(Object.keys(box.lines)).toEqual(["ana-sales"]);
    for (const shown of ["CRM", "save_order", "Forn. Leste", "40"]) expect(box.card()!.subtitle).toContain(shown);
    expect(simpleAsk(box.card()), "it can be asked in their direct conversation of the messenger").toMatchObject({ is: "approval" });
    expect(box.told).toHaveLength(1);
  });

  it("is theirs alone, once, and only for that card", async () => {
    const box = fixture(), ended = box.ask();
    await box.settle();
    const id = box.card()!.requestId!;
    expect(box.asks.resolve("leo", "ana-sales", id, true, "web")).toBe("not-theirs");
    expect(box.asks.resolve(null, "ana-sales", id, true, "web")).toBe("not-theirs");
    expect(box.asks.resolve("ana", "group-line", id, true, "web")).toBeNull();
    await box.settle();
    expect(ended).toEqual([]);
    expect(box.asks.resolve("ana", "ana-sales", id, true, "messenger")).toBe("allowed");
    await box.settle();
    expect(ended).toEqual([true]);
    expect(box.card()).toMatchObject({ answered: "allow", groupRequest: { result: "allowed" } });
    expect(box.asks.resolve("ana", "ana-sales", id, true, "web"), "it was answered").toBe("over");
  });

  it("shows no key that is among the values", async () => {
    const box = fixture(), key = ["sk-ant-", "api03-", "a1B2".repeat(12)].join("");
    box.ask({ args: { note: key } });
    await box.settle();
    expect(box.card()!.subtitle).toContain("note");
    expect(box.card()!.subtitle).not.toContain(key);
  });

  it("may be a no", async () => {
    const box = fixture(), ended = box.ask();
    await box.settle();
    expect(box.asks.resolve("ana", "ana-sales", box.card()!.requestId!, false, "web")).toBe("denied");
    await box.settle();
    expect(ended).toEqual([false]);
    expect(box.card()).toMatchObject({ answered: "deny", groupRequest: { result: "denied" } });
  });

  it.each(["delete", "grant-access"] as const)("to %s is given on the web, and is not asked in the messenger", async (cls) => {
    const box = fixture(), ended = box.ask({ cls });
    await box.settle();
    const id = box.card()!.requestId!;
    expect([liveCardKind(box.card()), simpleAsk(box.card())]).toEqual(["review", null]);
    expect(box.asks.resolve("ana", "ana-sales", id, true, "messenger")).toBe("only-web");
    await box.settle();
    expect(ended).toEqual([]);
    expect(box.asks.resolve("ana", "ana-sales", id, true, "web")).toBe("allowed");
  });

  it("is a no when nobody answers in nine minutes, and a late yes runs nothing", async () => {
    const box = fixture(), ended = box.ask();
    await box.settle(9 * 60_000);
    expect(ended).toEqual([false]);
    expect(box.card()).toMatchObject({ expired: true, options: [], groupRequest: { result: "expired" } });
    expect(box.asks.resolve("ana", "ana-sales", box.card()!.requestId!, true, "web")).toBe("over");
  });

  it("is a no when there is nowhere to ask, or not everything fits in what is shown", async () => {
    const box = fixture();
    box.now.direct = null;
    const nowhere = box.ask();
    box.now.direct = "ana-sales";
    const long = box.ask({ args: { text: "a".repeat(20_000) } });
    await box.settle();
    expect([nowhere, long, Object.keys(box.lines)]).toEqual([[false], [false], []]);
  });

  it("is taken from the web and from the messenger as who answers there, and says why it was not", async () => {
    const box = fixture(), as = (id: string | null) => ({ is: id }) as unknown as RequestAuth, ended = box.ask({ cls: "delete" });
    await box.settle();
    const requestId = box.card()!.requestId!, give = (id: string | null, behavior = "allow") => box.asks.answer({ threadId: "ana-sales", requestId, behavior, auth: as(id) });
    expect([give("leo")!.status, give(null)!.status, give("ana", "answer")!.status]).toEqual([403, 403, 400]);
    expect(asNarrowed(personKeyOf("ana"), () => give("ana"))!.status, "it deletes: only on the web").toBe(403);
    expect(box.asks.answer({ threadId: "ana-sales", requestId: "other", behavior: "allow", auth: as("ana") })).toBeNull();
    expect(ended).toEqual([]);
    expect(give("ana")).toEqual({ status: 200, body: { ok: true, outcome: "allowed-once" } });
    expect(give("ana")).toEqual({ status: 200, body: { ok: true, outcome: "unavailable" } });
    await box.settle();
    expect(ended).toEqual([true]);
  });

  it("knows whose each card is, while it waits", async () => {
    const box = fixture();
    box.ask();
    await box.settle();
    const id = box.card()!.requestId!;
    expect(box.asks.whose("ana-sales", id)).toEqual({ person: "ana", group: "group-line", bot: "sales" });
    expect(box.asks.whose("other", id)).toBeNull();
    box.asks.resolve("ana", "ana-sales", id, false, "web");
    expect(box.asks.whose("ana-sales", id)).toBeNull();
  });

  it("does not outlive the server: the card of another run is over, and so is what waits when it stops", async () => {
    const box = fixture(), ended = box.ask();
    await box.settle();
    box.asks.close();
    await box.settle();
    expect(ended).toEqual([false]);
    box.lines.old = [{ id: "x", role: "bot", kind: "options", at: 1, card: { title: "", subtitle: "", options: ["Allow", "Deny"], requestId: "r", tool: "t", groupRequest: { tool: "t" } } } as unknown as Message];
    expect(box.asks.resolve("ana", "old", "r", true, "web")).toBe("over");
    expect(box.card("old")).toMatchObject({ dismissed: true, answered: "unavailable" });
    expect(box.asks.resolve("ana", "old", "other", true, "web"), "no card of a group").toBeNull();
  });
});
