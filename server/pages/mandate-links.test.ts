// A public link with nobody watching (2026-12-21-03, F6b): only the page its automation's mandate names, given by its
// responsible beforehand; through the bot's publish route, with the real publisher, links and mandate.
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Mandate } from "../../shared/mandate.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { AutomationItem } from "../host/automation-authority.ts";
import { createAutomationLog } from "../host/automation-log.ts";
import { createMandate } from "../host/mandate.ts";
import { createMandateGate } from "../mandate-gate.ts";
import { createPublishedPages } from "./service.ts";

const MARCOS = `p_${"m".repeat(22)}`, BIA = `p_${"b".repeat(22)}`;
const DAY = 24 * 60 * 60_000;
let dir: string, work: string, data: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-mandate-link-"));
  work = join(dir, "work");
  data = join(dir, "data");
  mkdirSync(work, { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function write(folder: string, html: string) {
  mkdirSync(join(work, folder), { recursive: true });
  writeFileSync(join(work, folder, "index.html"), html);
}

const NONE: Mandate = { classes: [], native: "refused", outside: "refuse" };
const granting = (source = "status", days: number | null = null, more: Partial<Mandate> = {}): Mandate =>
  ({ ...NONE, publicPages: [{ bot: "bot", source, days }], ...more });

function setup() {
  const state = { on: true, now: Date.now(), botAsks: false, maxDays: null as number | null };
  const permissions = new Map<string, Set<Permission>>([MARCOS, BIA].map((person) => [person, new Set<Permission>(["routines.create", "bots.trust", "publish.create"])]));
  const item: AutomationItem = { id: "r1", name: "Status", botId: "bot", createdBy: MARCOS, enabled: true };
  const log = createAutomationLog({ file: join(dir, "log.json") });
  const boot = (before?: (mandates: ReturnType<typeof createMandate>) => void) => {
    const mandates = createMandate({
      file: join(dir, "mandates.json"), pendingFile: join(dir, "pending.json"), log,
      authority: { item: (id) => (id === "r1" ? item : undefined), subjectOf: (id) => (id === "r1" ? { kind: "routine", id } : undefined), blocked: () => undefined },
      turns: { automationOf: (_t, g) => (g === "chat" ? undefined : "r1"), byAutomation: (t, g) => t !== "api" && g !== "chat", askersOf: (_t, g) => (g === "chat" ? [item.createdBy!] : []) },
      runOf: (_t, g) => (g === "chat" ? undefined : g),
      waitSetByPerson: () => false, botApiThread: (threadId) => threadId === "api", permissionsOf: (key) => permissions.get(key) ?? null, ownerOf: () => null, ownAgent: () => false,
      botAsksBeforeSending: () => state.botAsks, confined: () => false, resumable: () => true, refused: () => {}, waiting: () => {}, personId: (key) => key, audit: () => {},
      now: () => state.now,
    });
    before?.(mandates);
    const pages = createPublishedPages({
      dataDir: data, patch: () => {}, mandates,
      publicLinks: {
        enabled: () => state.on, mayPublish: (person) => permissions.get(person)?.has("publish.create") === true,
        validity: () => ({ days: [7, 30, 90], defaultDays: 30, maxDays: state.maxDays }), now: () => state.now,
      },
    });
    return { mandates, pages };
  };
  let live = boot();
  let run = 0;
  const call = async (options: { folder?: string; public?: boolean; botId?: string; generation?: string; days?: number; threadId?: string; pageId?: string } = {}) => {
    const answer = { status: 0, body: {} as { ok?: boolean; text?: string; error?: string } };
    const generation = options.generation ?? `run${++run}`;
    await live.pages.internal({
      method: "POST", path: "/api/internal/pages/publish", res: {} as never,
      json: (_res, status, body) => { answer.status = status; answer.body = body as typeof answer.body; },
      botId: options.botId ?? "bot", threadId: options.threadId ?? "t1", generation, actor: item.createdBy, unattended: () => generation !== "chat",
      readBody: async () => ({ path: join(work, options.folder ?? "status"), title: "Status", ...(options.public === false ? {} : { visibility: "public" }), ...(options.days ? { days: options.days } : {}), ...(options.pageId ? { page_id: options.pageId } : {}) }),
      requireActive: () => {}, signal: new AbortController().signal, folders: async () => ({ roots: [work] }), post: () => "m1",
    });
    return answer;
  };
  write("status", "<p>v1</p>");
  write("other", "<p>secret</p>");
  const give = (mandate: Mandate) => live.mandates.give("r1", mandate, { person: item.createdBy!, unattended: false });
  const links = () => live.pages.publicLinks.list();
  const shown = () => {
    const path = links()[0]?.path;
    return path ? live.pages.publicLinks.resolve(path.split("/")[2]!)?.read("")?.toString() ?? null : null;
  };
  const events = (type: string) => log.events().filter((line) => line.type === type);
  return { state, permissions, item, call, give, links, shown, events, log, restart: (before?: Parameters<typeof boot>[0]) => { live = boot(before); }, mandates: () => live.mandates, pages: () => live.pages };
}

describe("a routine with the folder in its mandate", () => {
  it("publishes the link with no card, and the next run updates the same address", async () => {
    const f = setup();
    f.give(granting());
    expect(await f.call()).toMatchObject({ status: 200 });
    const [first] = f.links();
    expect(first).toMatchObject({ state: "public", live: false });
    expect(first).not.toHaveProperty("pending");
    expect(f.shown()).toBe("<p>v1</p>");
    write("status", "<p>v2</p>");
    // A plain republish is enough: the mandate covers publishing and updating.
    const second = await f.call({ public: false });
    expect(f.shown()).toBe("<p>v2</p>");
    expect(f.links()).toHaveLength(1);
    expect(f.links()[0]!.path).toBe(first!.path);
    expect(second.body.text).not.toContain(first!.path);
    expect(f.events("data-egress").length).toBeGreaterThan(0);
    expect(JSON.stringify(f.log.events())).not.toMatch(/\/p\/|<p>/);
  });

  // What the bot reads is what it tells the person: it never says "not public" about a page that has a public link.
  it("tells the bot the page has a public link, never that it is not on the public web", async () => {
    const f = setup();
    f.give(granting());
    for (const made of [await f.call(), await f.call({ public: false })]) {
      expect(made.body.text).toMatch(/also has a public link/);
      expect(made.body.text).not.toMatch(/not on the public web|for you only|Only you can open/);
    }
    const plain = await f.call({ folder: "other", public: false });
    expect(plain.body.text).toMatch(/not on the public web/);
  });

  it("is refused for any other folder, bot or file, and for the class alone, with nothing public", async () => {
    for (const [mandate, options] of [
      [granting(), { folder: "other" }],
      [granting(), { botId: "another" }],
      [granting(), { folder: "status/index.html" }],
      [{ ...NONE, classes: ["send-pay"] } as Mandate, {}],
    ] as const) {
      const f = setup();
      f.give(mandate);
      const answer = await f.call(options);
      expect(answer.status).toBe(403);
      expect(f.links()).toEqual([]);
      expect(f.pages().store.list()).toEqual([]);
      expect(f.events("mandate-refused").length).toBeGreaterThan(0);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(work, { recursive: true });
    }
  });

  it("does not follow a link put where the named folder was", async () => {
    const f = setup();
    f.give(granting());
    rmSync(join(work, "status"), { recursive: true });
    symlinkSync(join(work, "other"), join(work, "status"));
    expect((await f.call()).status).toBe(403);
    expect(f.links()).toEqual([]);
  });

  it("waits for the person with the files as they were, survives a restart, and their yes publishes that copy", async () => {
    const f = setup();
    f.give({ ...NONE, classes: ["write"], outside: "wait" });
    expect((await f.call()).status).toBe(200);
    expect(f.shown()).toBeNull();
    expect(f.events("mandate-waiting")).toHaveLength(1);
    write("status", "<p>later</p>");
    await f.call();
    expect(f.mandates().pendings().filter((one) => one.state === "waiting")).toHaveLength(1);
    f.restart();
    const [pending] = f.mandates().pendings().filter((one) => one.state === "waiting");
    expect(f.mandates().answer(pending!.id, true, MARCOS)).toBe(true);
    expect(f.shown()).toBe("<p>v1</p>");
  });

  it("drops the frozen copy on a no and when nobody answers in time", async () => {
    for (const settle of ["no", "late"] as const) {
      const f = setup();
      f.give({ ...NONE, classes: ["write"], outside: "wait", waitMinutes: 1 });
      await f.call();
      const [pending] = f.mandates().pendings();
      if (settle === "no") f.mandates().answer(pending!.id, false, MARCOS);
      else { f.state.now += 2 * 60_000; f.mandates().answer(pending!.id, true, MARCOS); }
      expect(f.links()).toEqual([]);
      expect(() => f.pages().publicLinks.preview(pending!.page!.pageId, MARCOS)).not.toThrow();
      expect(f.pages().publicLinks.preview(pending!.page!.pageId, MARCOS)).toMatchObject({ ok: false });
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(work, { recursive: true });
    }
  });

  it("drops the frozen copy of a wait settled before the pages were up", async () => {
    const f = setup();
    f.give({ ...NONE, classes: ["write"], outside: "wait" });
    await f.call();
    const [pending] = f.mandates().pendings();
    f.restart((mandates) => { mandates.answer(pending!.id, false, MARCOS); });
    expect(existsSync(join(data, "public-pages-pending", pending!.page!.pageId))).toBe(false);
  });

  it("stops updating when the person loses the permission, or the link lasts longer than the mandate allows", async () => {
    const f = setup();
    f.give(granting());
    await f.call();
    f.permissions.get(MARCOS)!.delete("publish.create");
    write("status", "<p>v2</p>");
    await f.call({ public: false });
    expect(f.shown()).toBe("<p>v1</p>");

    f.permissions.get(MARCOS)!.add("publish.create");
    f.state.now += DAY;
    await f.call({ public: false });
    expect(f.shown()).toBe("<p>v2</p>");
  });

  it("does not renew a person's longer link under a shorter mandate, and renews no live link without one", async () => {
    const f = setup();
    await f.call({ generation: "chat", public: false });
    const links = f.pages().publicLinks, pageId = f.pages().store.list()[0]!.pageId;
    const asked = links.request(pageId, MARCOS, { days: 90, live: true });
    if (!asked.ok) throw new Error(asked.reason);
    links.approve(pageId, MARCOS, asked.requestId);
    write("status", "<p>v2</p>");
    await f.call({ public: false });
    expect(f.shown()).toBe("<p>v1</p>");
    f.give(granting("status", 7));
    await f.call({ public: false });
    expect(f.shown()).toBe("<p>v1</p>");
    f.give(granting());
    await f.call({ public: false });
    expect(f.shown()).toBe("<p>v2</p>");
  });

  it("does not make again a link that was taken down or ran out", async () => {
    for (const end of ["revoked", "expired"] as const) {
      const f = setup();
      f.give(granting("status", 7));
      await f.call();
      if (end === "revoked") f.pages().publicLinks.revoke(f.pages().store.list()[0]!.pageId, MARCOS);
      else f.state.now += 8 * DAY;
      write("status", "<p>v2</p>");
      await f.call();
      expect(f.shown()).toBeNull();
      // Unpublishing the page and publishing it again is not a way back either.
      if (end === "revoked") {
        await f.pages().publisher.unpublish({ pageId: f.pages().store.list()[0]!.pageId, botId: "bot", roots: [work], scope: { botId: "bot", person: MARCOS }, call: {} as never });
        await f.call();
        expect(f.shown()).toBeNull();
      }
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(work, { recursive: true });
    }
  });

  it("gives who takes the automation over neither the mandate nor the link", async () => {
    const f = setup();
    f.give(granting());
    await f.call();
    f.item.createdBy = BIA;
    write("status", "<p>v2</p>");
    expect((await f.call()).status).toBe(403);
    expect(f.shown()).toBe("<p>v1</p>");
  });

  it("obeys the switch, the ceiling and the bot's own ask-every-time rule", async () => {
    for (const hold of [(f: ReturnType<typeof setup>) => { f.state.on = false; }, (f: ReturnType<typeof setup>) => { f.state.maxDays = 30; }, (f: ReturnType<typeof setup>) => { f.state.botAsks = true; }]) {
      const f = setup();
      f.give(granting());
      hold(f);
      expect((await f.call()).status).toBe(403);
      expect(f.links()).toEqual([]);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(work, { recursive: true });
    }
  });

  it("leaves a person's turn as it was: a card to confirm, nothing public, whatever the mandate", async () => {
    const f = setup();
    f.give(granting());
    expect((await f.call({ generation: "chat" })).status).toBe(200);
    expect(f.links()).toMatchObject([{ state: "pending" }]);
  });
});

describe("a turn with nobody there that the mandate does not speak for", () => {
  it("publishes nothing when it asks for a public link", async () => {
    const f = setup();
    f.give(granting());
    expect((await f.call({ threadId: "api" })).status).toBe(403);
    expect(f.pages().store.list()).toEqual([]);
  });

  it("shows nothing of another source that took the page over before the link was made", async () => {
    const f = setup();
    await f.call({ generation: "chat", public: false, folder: "other" });
    const pageId = f.pages().store.list()[0]!.pageId;
    expect(f.pages().publicLinks.byMandate(pageId, { person: MARCOS, days: null, create: true, source: join(work, "status") })).toMatchObject({ ok: false });
    expect(f.links()).toEqual([]);
  });
});

describe("a request that arrives over a link between agents", () => {
  it("neither makes nor renews a public link, whatever the mandate of anyone says", async () => {
    const f = setup();
    f.give(granting());
    await f.call();
    f.mandates().registerLinkSource((turn) => (turn.threadId === "linked" ? { subject: { kind: "link", id: "l1" }, classes: [] } : undefined));
    write("status", "<p>v2</p>");
    expect((await f.call({ threadId: "linked" })).status).toBe(403);
    expect((await f.call({ threadId: "linked", public: false })).status).toBe(200);
    expect(f.shown()).toBe("<p>v1</p>");
  });
});

describe("the mandate names one page: this bot, this source", () => {
  it("leaves another page of the same person, and its link, alone when the named folder is published over it", async () => {
    for (const visibility of [true, false]) {
      const f = setup();
      await f.call({ generation: "chat", public: false, folder: "other" });
      const pageId = f.pages().store.list()[0]!.pageId, links = f.pages().publicLinks;
      const asked = links.request(pageId, MARCOS, { days: 7 });
      if (!asked.ok) throw new Error(asked.reason);
      links.approve(pageId, MARCOS, asked.requestId);
      f.give(granting());
      const answer = await f.call({ pageId, public: visibility });
      expect(answer.status).toBe(403);
      expect(f.shown()).toBe("<p>secret</p>");
      expect(f.pages().store.get(pageId)!.source).toMatch(/other$/);
      expect(f.pages().files.read(pageId, "index.html")?.toString()).toBe("<p>secret</p>");
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(work, { recursive: true });
    }
  });

  it("takes the page_id of its own page", async () => {
    const f = setup();
    f.give(granting());
    await f.call();
    write("status", "<p>v2</p>");
    expect((await f.call({ pageId: f.pages().store.list()[0]!.pageId })).status).toBe(200);
    expect(f.shown()).toBe("<p>v2</p>");
  });

  it("does not replace a request the person is still to confirm, waiting or not", async () => {
    const f = setup();
    await f.call({ generation: "chat", public: false, folder: "other" });
    const pageId = f.pages().store.list()[0]!.pageId;
    const asked = f.pages().publicLinks.request(pageId, MARCOS, { days: 7 });
    if (!asked.ok) throw new Error(asked.reason);
    f.give({ ...NONE, classes: ["write"], outside: "wait" });
    await f.call({ folder: "other" });
    expect(f.pages().publicLinks.status(pageId)!.pending!.requestId).toBe(asked.requestId);
    expect(f.mandates().pendings()).toEqual([]);
  });
});

describe("a turn with nobody there and no \"write\" in its mandate", () => {
  /** The server's two steps: the mandate's door, then the route. */
  const behindTheDoor = async (f: ReturnType<typeof setup>, options: { folder: string; public: boolean }) => {
    const gate = createMandateGate({ mandates: f.mandates(), generationOf: () => "door", roomOf: () => null, triggerKind: () => null } as never);
    const refused = gate.route({ botId: "bot", threadId: "t1", generation: "door" }, "/api/internal/pages/publish",
      { path: join(work, options.folder), title: "Status", ...(options.public ? { visibility: "public" } : {}) });
    return refused ? { status: 403 } : f.call({ ...options, generation: "door" });
  };

  it.each([["a plain publish", false], ["a public link asked for", true]] as const)("saves no folder and asks for no link: %s", async (_name, isPublic) => {
    for (const outside of ["refuse", "wait"] as const) {
      const f = setup();
      f.give({ ...NONE, outside });
      await behindTheDoor(f, { folder: "other", public: isPublic });
      expect({ outside, pages: f.pages().store.list(), links: f.links() }).toEqual({ outside, pages: [], links: [] });
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(work, { recursive: true });
    }
  });

  it("still publishes the page its mandate names for a public link", async () => {
    const f = setup();
    f.give(granting());
    expect((await behindTheDoor(f, { folder: "status", public: true })).status).toBe(200);
    expect(f.shown()).toBe("<p>v1</p>");
  });
});

describe("who may put a page in a mandate", () => {
  it("is the responsible alone, with the permission to publish, and never the automation itself", () => {
    const f = setup();
    expect(() => f.mandates().give("r1", granting(), { person: BIA, unattended: false })).toThrow(/responsible/);
    expect(() => f.mandates().give("r1", granting(), { person: MARCOS, unattended: true })).toThrow(/widen/);
    f.permissions.get(MARCOS)!.delete("publish.create");
    expect(() => f.give(granting())).toThrow(/publish/);
    f.permissions.get(MARCOS)!.add("publish.create");
    expect(() => f.give({ ...NONE, publicPages: [{ bot: "stranger", source: "status", days: null }] })).toThrow(/bot/);
    expect(f.mandates().get("r1")).toBeUndefined();
  });

  it("counts for nothing when the saved file names another giver", async () => {
    const f = setup();
    writeFileSync(join(dir, "mandates.json"), JSON.stringify({ v: 1, mandates: { r1: { by: BIA, mandate: granting() } } }));
    f.restart();
    expect((await f.call()).status).toBe(403);
  });
});
