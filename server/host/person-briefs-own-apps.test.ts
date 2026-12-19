// Server mode (2026-12-17-21): a person's brief reads mail and calendar with their own connected apps, or nothing, and
// its presses are theirs alone. Real store, routines and checks over a fake connected-apps service.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import { ensureDefaultBot } from "../default-bot.ts";
import { closeMessageDb } from "../message-db.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { RoutineManager, type RoutineRun } from "../routines.ts";
import { Store, type BotRecord } from "../store.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import { createProactive } from "./proactive.ts";
import { ownerTestSession } from "../testing/session.ts";

const ANA = personKeyOf("user-ana");
const BIA = personKeyOf("user-bia");
const session = (userId: string, scopes: string[] = ["client"]): RequestAuth =>
  ({ kind: "session", scopes, session: { id: `s-${userId}`, userId, identityPerson: true } }) as never;
const ANAS = session("user-ana");
const BIAS_ADMIN = session("user-bia", ["admin", "client"]);
const OPERATOR: RequestAuth = ownerTestSession();

interface Server { connected: Set<string>; asked: Array<{ who: string; slug: string }>; permissions: Set<Permission>; shared: Set<string>; dreamt?: boolean }
const fresh = (connected = [ANA, BIA]): Server => ({ connected: new Set(connected), asked: [], permissions: new Set(["routines.create"]), shared: new Set() });

const who = (as: unknown) => (as as { token?: string } | undefined)?.token ?? "place";
const mailOf = (person: string) => (person === ANA ? { id: "ana-mail", from: "Ada <ada@ana.test>" } : { id: "bia-mail", from: "Bob <bob@bia.test>" });
const message = (person: string) => ({ messageId: mailOf(person).id, threadId: `t-${mailOf(person).id}`, sender: mailOf(person).from, subject: `Secret of ${mailOf(person).id}`,
  messageTimestamp: new Date(Date.now() - 60_000).toISOString(), labelIds: ["INBOX", "UNREAD"] });

function start(server: Server = fresh()) {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const botFor = (person: string) => store.bots.find((one) => one.defaultBot?.person === person) ?? ensureDefaultBot(store, { dataDir: DATA_DIR, person })!;
  const bots = { [ANA]: botFor(ANA), [BIA]: botFor(BIA) };
  let routines: RoutineManager | null = null;
  const proactive = createProactive({
    store, cfg: {} as AppConfig, dataDir: DATA_DIR, routines: () => routines,
    composio: {
      configured: () => true,
      connectedServices: async (_cfg: AppConfig, as?: unknown) => {
        server.asked.push({ who: who(as), slug: "inventory" });
        return { gmail: { connected: true }, googlecalendar: { connected: true } };
      },
      relayMcp: async (_cfg: AppConfig, payload: never, _session?: string, _before?: unknown, _signal?: AbortSignal, as?: unknown) => {
        const frame = payload as { id?: string; params?: { arguments?: { tools?: Array<{ tool_slug: string }> } } };
        const slug = frame.params?.arguments?.tools?.[0]?.tool_slug;
        if (!slug) return { status: 200, bytes: new TextEncoder().encode("{}"), transportSessionId: "s" };
        server.asked.push({ who: who(as), slug });
        const data = slug === "GMAIL_FETCH_EMAILS" ? { messages: [message(who(as))] }
          : slug === "GMAIL_GET_PROFILE" ? { emailAddress: "me@x.test" }
            : slug === "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID" ? message(who(as)) : { messages: [], items: [] };
        const text = JSON.stringify({ successful: true, data: { results: [{ tool_slug: slug, response: { successful: true, data } }] } });
        return { status: 200, bytes: new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id: frame.id, result: { content: [{ type: "text", text }] } })), transportSessionId: "s" };
      },
    },
    registry: { get: () => ({ driverKind: "claudeAgent", adapter: {} as never }) },
    mainThread: (botId) => store.bot(botId)?.threadId, threadBusy: () => false, notify: () => {}, engineName: () => "Claude", needsYou: () => [], hostTimeZone: () => "UTC",
    decide: () => {}, stale: () => false, release: () => {}, owned: () => {},
    ideas: () => ({ ideas: server.dreamt === false ? [] : ["Make the weekly orchid note a routine"], conversations: 2, threads: [] }),
    people: {
      active: () => [ANA, BIA], may: (_person, permission) => server.permissions.has(permission), isActive: () => true,
      visible: () => ({ everything: false, thread: () => true, bot: () => true, group: () => true, routineShown: () => true, goneRoom: () => false }) as never,
      needsYou: () => [], maySpend: () => true,
      privateTo: (threadId) => (server.shared.has(threadId) ? null : store.botByThread(threadId)?.defaultBot?.person ?? null),
    },
    own: {
      person: (routine, firedBy) => (routine.createdBy && (firedBy === undefined || firedBy === routine.createdBy) ? routine.createdBy : null),
      apps: (person) => (server.connected.has(person) ? { cfg: {} as AppConfig, as: { url: "https://broker.test", token: person } as never } : null),
    },
  });
  const authority = createAutomationAuthority({ people: { permissionsOf: () => server.permissions } });
  routines = new RoutineManager({ authority, file: join(DATA_DIR, "routines.json"), botState: () => "ready", createTask: () => ({ threadId: "t" }), startTurn: async () => {}, checks: proactive.checks });
  const manager = routines;
  const cards = (person: string, threadId = bots[person]!.threadId) => JSON.stringify(store.messagesFor(threadId).filter((row) => row.serverCard).map((row) => row.widget?.root));
  const card = (person: string) => store.messagesFor(bots[person]!.threadId).findLast((row) => row.serverCard)!;
  const routine = (person: string) => manager.listRoutines().find((one) => one.createdBy === person && one.deliver === "brief")!;
  const arrive = (person: string, language = "en") => proactive.people!.arrive(person, "desktop", "UTC", language);
  /** One check of the person's routine; its run, if any, is answered by picking their email, and ends. */
  async function watch(person: string): Promise<string> {
    const result = await proactive.checks.check(routine(person), { manual: false });
    if (!result.run) return "";
    const bot: BotRecord = bots[person]!;
    const threadId = store.createTask(bot.id, "Brief run", false)!.threadId;
    store.appendMessage(threadId, { role: "bot", kind: "text", turnId: "turn-1", text: JSON.stringify({ important: [{ id: mailOf(person).id, why: "I think it matters.", needsReply: false }], prep: [] }) });
    const run: RoutineRun = { id: `run-${person}`, routineId: routine(person).id, routineName: "Brief", target: "bot", botId: bot.id, runOn: "computer", scheduledFor: Date.now(),
      status: "completed", manual: false, threadId, checkKey: result.run.key, deliver: "brief", access: "read-and-draft", createdAt: Date.now() };
    proactive.checks.settled(run);
    proactive.runSettled(run, "turn-1");
    await vi.waitFor(() => expect(cards(person)).toContain(`Secret of ${mailOf(person).id}`));
    return result.run.prompt;
  }
  const press = (by: RequestAuth, owner: string, type: "dismiss_row" | "draft_reply", messageId = mailOf(owner).id) =>
    proactive.serverPress(bots[owner]!, bots[owner]!.threadId, card(owner).id, { type, payload: { messageId } }, by);
  return { server, store, bots, proactive, routines: manager, cards, card, routine, arrive, watch, press };
}

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

describe("a person's brief routine", () => {
  it("checks calendar, mail and runs, and no longer says it consults neither", async () => {
    const s = start();
    await s.arrive(ANA, "pt-br");
    expect(s.routine(ANA)).toMatchObject({ checks: ["calendar", "mail", "runs"], access: "read-and-draft" });
    expect(s.routine(ANA).prompt).not.toMatch(/Não consulta/);
  });

  it.each([
    ["en", "Gathers what is waiting for you and what your routines did. It consults no email and no calendar."],
    ["pt-br", "Junta o que espera por você e o que suas rotinas fizeram. Não consulta e-mail nem agenda."],
  ])("made before with runs alone (%s) is brought up to date, still theirs and on", async (language, prompt) => {
    const s = start();
    await s.arrive(ANA, language);
    const current = s.routine(ANA).prompt;
    s.routines.update(s.routine(ANA).id, { checks: ["runs"], prompt }, undefined, { person: ANA });
    await s.arrive(ANA, language);
    expect(s.routine(ANA)).toMatchObject({ checks: ["calendar", "mail", "runs"], prompt: current, createdBy: ANA, enabled: true });
  });

  it("keeps the person's own instructions and checks", async () => {
    const s = start();
    await s.arrive(ANA);
    s.routines.update(s.routine(ANA).id, { checks: ["runs"], prompt: "Only my routines, please." }, undefined, { person: ANA });
    await s.arrive(ANA);
    expect(s.routine(ANA)).toMatchObject({ checks: ["runs"], prompt: "Only my routines, please." });
  });
});

describe("what a person's brief reads", () => {
  it("says how to connect while no app of theirs serves their DmzBot, every day, and reads nothing", async () => {
    const s = start(fresh([BIA]));
    await s.arrive(ANA);
    await s.watch(ANA);
    expect(s.cards(ANA)).toContain("brief.card.introInternal");
    expect(s.cards(ANA)).not.toContain("brief.card.yourDay");
    expect(s.server.asked).toEqual([]);
  });

  it("still posts a card for a day of finished routines alone, with their apps connected", async () => {
    const s = start({ ...fresh(), dreamt: false });
    const done: RoutineRun = { id: "other", routineId: "x", routineName: "Weekly report", target: "bot", botId: s.bots[ANA]!.id, runOn: "computer", scheduledFor: Date.now(),
      status: "completed", manual: false, createdAt: Date.now(), finishedAt: Date.now() };
    vi.spyOn(s.routines, "listRuns").mockReturnValue([done]);
    await s.arrive(ANA);
    await vi.waitFor(() => expect(s.cards(ANA)).toContain("Weekly report"));
  });

  it("keeps the place's own brief and watch from reading or showing anyone's mail, with a Chief and both people here", async () => {
    const s = start();
    const clive = s.store.createBot({ name: "Clive" });
    s.store.setChiefOfStaff(clive.id);
    await s.arrive(ANA);
    await s.arrive(BIA);
    await s.watch(ANA);
    await s.watch(BIA);
    expect(s.proactive.ensureWatch(), "a server makes no watch of the place's").toBeNull();
    await s.proactive.brief.active("desktop", "UTC", "en");
    s.proactive.brief.tick();
    expect(s.server.asked.filter((one) => one.who === "place"), "the place's own apps").toEqual([]);
    const shown = (threadId: string) => JSON.stringify(s.store.messagesFor(threadId).map((row) => row.widget?.root));
    expect(shown(clive.threadId), "the Chief's chat").not.toContain("Secret of");
    expect(s.cards(ANA)).not.toContain("bia-mail");
    expect(s.cards(BIA)).not.toContain("ana-mail");
  });

  it("keeps each person's own time zone for their meetings", async () => {
    const s = start();
    await s.proactive.people!.arrive(ANA, "desktop", "Asia/Tokyo", "en");
    await s.proactive.people!.arrive(BIA, "desktop", "America/Sao_Paulo", "en");
    expect([s.proactive.people!.timeZone(ANA), s.proactive.people!.timeZone(BIA)]).toEqual(["Asia/Tokyo", "America/Sao_Paulo"]);
  });

  it("is not internal with their apps connected, and reads them alone", async () => {
    const s = start();
    await s.arrive(ANA);
    await s.watch(ANA);
    expect(s.cards(ANA)).toContain("Secret of ana-mail");
    expect(s.cards(ANA)).not.toContain("brief.card.introInternal");
    expect(new Set(s.server.asked.map((one) => one.who))).toEqual(new Set([ANA]));
    expect(s.cards(BIA)).not.toContain("Secret of ana-mail");
  });

  it("reads headers back after a restart from their apps alone", async () => {
    const before = start();
    await before.arrive(ANA);
    await before.watch(ANA);
    const server = fresh();
    const s = start(server);
    await s.arrive(ANA, "pt-br");
    expect(server.asked.filter((one) => one.slug === "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID").map((one) => one.who)).toEqual([ANA]);
    expect(new Set(server.asked.map((one) => one.who))).toEqual(new Set([ANA]));
  });

  it("takes their mail off the card once their apps no longer serve the bot", async () => {
    const s = start();
    await s.arrive(ANA);
    await s.watch(ANA);
    s.server.connected.delete(ANA);
    s.proactive.people!.changed();
    await vi.waitFor(() => expect(s.cards(ANA)).not.toContain("Secret of ana-mail"));
    expect(s.cards(ANA)).toContain("brief.card.introInternal");
  });

  it("posts its cards only in a chat private to them", async () => {
    const s = start();
    await s.arrive(ANA);
    const first = s.bots[ANA]!.threadId;
    s.server.shared.add(first);
    const next = s.store.createTask(s.bots[ANA]!.id, "Mine alone", true)!.threadId;
    await s.proactive.people!.report({ routine: s.routine(ANA), at: Date.now(), remind: [{ id: "m", title: "Private dentist", start: Date.now() + 600_000, end: Date.now() + 900_000, allDay: false, status: "confirmed", selfDeclined: false, attendees: [] }] });
    expect(s.cards(ANA, first)).not.toContain("Private dentist");
    expect(s.cards(ANA, next)).toContain("Private dentist");
  });
});

describe("the presses of a person's brief", () => {
  async function both() {
    const s = start();
    for (const person of [ANA, BIA]) {
      await s.arrive(person);
      await s.watch(person);
    }
    return s;
  }

  it("are refused to anyone else, admin and operator included", async () => {
    const s = await both();
    for (const by of [BIAS_ADMIN, OPERATOR]) {
      expect(s.press(by, ANA, "dismiss_row")).toBe("someone-elses");
      expect(s.press(by, ANA, "draft_reply")).toBe("someone-elses");
    }
    expect(s.cards(ANA)).toContain("Secret of ana-mail");
  });

  it("work for the person from their own session", async () => {
    const s = await both();
    expect(s.press(ANAS, ANA, "draft_reply")).toBeNull();
    const records = s.proactive.pressRecords(s.bots[ANA]!, { type: "draft_reply", payload: { messageId: "ana-mail" } });
    expect(records).toContain("ana-mail");
    expect(records).toContain("Gmail draft");
    expect(s.proactive.pressRecords(s.bots[BIA]!, { type: "draft_reply", payload: { messageId: "ana-mail" } })).toBeNull();
    expect(s.press(ANAS, ANA, "dismiss_row")).toBe("handled");
    await vi.waitFor(() => expect(s.cards(ANA)).not.toContain("Secret of ana-mail"));
  });

  it("sort mail by that person's own dismissals, never another's", async () => {
    const s = await both();
    expect(s.press(session("user-bia"), BIA, "dismiss_row")).toBe("handled");
    for (const person of [ANA, BIA]) s.routines.update(s.routine(person).id, { accounts: undefined }, undefined, { person });
    const prompts: Record<string, string> = {};
    for (const person of [ANA, BIA]) {
      rmSync(join(DATA_DIR, "routine-checks.json"), { force: true });
      const again = start();
      prompts[person] = (await again.proactive.checks.check(again.routine(person), { manual: false })).run!.prompt;
    }
    expect(prompts[BIA]).toContain("bob@bia.test");
    expect(prompts[BIA]).toContain("dismissed important-email rows");
    expect(prompts[ANA]).not.toContain("dismissed important-email rows");
  });
});
