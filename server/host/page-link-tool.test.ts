import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createPublishedPages } from "../pages/service.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createPageLinkTool, type PageLinkTurn } from "./page-link-tool.ts";

const ANA = "person:ana", BIA = "person:bia", BOSS = "person:boss";
const DAY = 24 * 60 * 60_000;
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-link-tool-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

type Row = { id: string; card?: Record<string, any> };

async function setup() {
  const state = { on: true, now: Date.now(), publishers: new Set([ANA, BIA]), managers: new Set([BOSS]), switched: [] as Array<[boolean, string]> };
  const pages = createPublishedPages({ dataDir: join(dir, "data"), patch: () => {},
    publicLinks: { enabled: () => state.on, mayPublish: (person) => state.publishers.has(person), now: () => state.now } });
  const work = join(dir, "work");
  const page = async (name: string, person: string) => {
    mkdirSync(join(work, name), { recursive: true });
    writeFileSync(join(work, name, "index.html"), `<p>${name}</p>`);
    await pages.publisher.publish({ botId: "bot-1", threadId: "t", path: name, title: name, person, roots: [work], post: () => "m1" });
    return pages.store.list().find((each) => each.title === name)!.pageId;
  };
  const approve = (pageId: string, person: string, days = 30) => {
    const asked = pages.publicLinks.request(pageId, person, { days });
    const done = pages.publicLinks.approve(pageId, person, asked.ok ? asked.requestId : "");
    return done.ok ? done.link.path!.split("/")[2]! : "";
  };
  const mine = await page("mine", ANA), theirs = await page("theirs", BIA);
  const tokens = [approve(mine, ANA), approve(theirs, BIA)];
  const rows: Row[] = [];
  const tool = createPageLinkTool({
    links: pages.publicLinks,
    switchLinks: (on, personId) => { state.switched.push([on, personId]); state.on = on; },
    permissionsOf: (key) => new Set([...(state.publishers.has(key) ? ["publish.create"] : []), ...(state.managers.has(key) ? ["server.manage"] : [])]),
    personOf: (auth) => (auth as unknown as { person?: { key: string; id: string } }).person ?? null,
    botName: () => "Reports",
    language: () => "en",
    now: () => state.now,
    store: {
      appendMessage: (_threadId, message) => { const row = { ...message, id: `m${rows.length + 1}` } as Row; rows.push(row); return row as never; },
      messagesFor: () => rows as never,
      patchMessage: (_threadId, id, patch) => { Object.assign(rows.find((row) => row.id === id)!, patch); return null as never; },
    },
  });
  const call = async (body: Record<string, unknown>, options: { actor?: string | null; unattended?: boolean } = {}) => {
    const actor = options.actor === undefined ? ANA : options.actor;
    const sent = { status: 0, text: "" };
    const turn: PageLinkTurn = { botId: "bot-1", threadId: "t", ...(actor ? { actor } : {}), unattended: options.unattended === true,
      holds: (permission) => (permission === "server.manage" ? state.managers.has(actor ?? "") : state.publishers.has(actor ?? "")) };
    await tool.internal({ method: "POST", path: "/api/internal/page-links", res: {} as never, turn, readBody: async () => body,
      json: ((_res: unknown, status: number, answer: { text?: string; error?: string }) => { sent.status = status; sent.text = answer.text ?? answer.error ?? ""; }) as never });
    for (const token of tokens) expect(sent.text).not.toContain(token);
    return sent;
  };
  const answer = (behavior: string, person: string | null = ANA) => tool.answer({ threadId: "t", requestId: rows.at(-1)!.card!.requestId, behavior,
    auth: (person ? { person: { key: person, id: `id-${person}` } } : {}) as unknown as RequestAuth });
  const link = (pageId: string) => pages.publicLinks.status(pageId);
  return { pages, state, rows, call, answer, link, mine, theirs, tokens };
}

describe("page_links", () => {
  it("lists a person's own links, and every link to who manages the server, never an address", async () => {
    const f = await setup();
    const own = await f.call({ action: "list" });
    expect(own).toMatchObject({ status: 200 });
    expect(own.text).toContain(f.mine);
    expect(own.text).not.toContain(f.theirs);
    const all = await f.call({ action: "list" }, { actor: BOSS });
    expect(all.text).toContain(f.mine);
    expect(all.text).toContain(f.theirs);
    expect(all.text).not.toContain("/p/");
  });

  it("takes down the person's own link, and anyone's for who manages the server", async () => {
    const f = await setup();
    expect((await f.call({ action: "remove", page_id: f.theirs })).status).toBe(404);
    expect((await f.call({ action: "remove", page_id: f.mine })).status).toBe(200);
    expect(f.link(f.mine)).toBeNull();
    expect((await f.call({ action: "remove", page_id: f.theirs }, { actor: BOSS })).status).toBe(200);
    expect(f.link(f.theirs)).toBeNull();
  });

  it("gives the person's own link a new address, only with the permission to publish", async () => {
    const f = await setup();
    const before = f.link(f.mine)!.path;
    expect((await f.call({ action: "new_address", page_id: f.theirs })).status).toBe(404);
    f.state.publishers.delete(ANA);
    expect((await f.call({ action: "new_address", page_id: f.mine })).status).toBe(403);
    expect(f.link(f.mine)!.path).toBe(before);
    f.state.publishers.add(ANA);
    expect((await f.call({ action: "new_address", page_id: f.mine })).status).toBe(200);
    expect(f.link(f.mine)!.path).not.toBe(before);
  });

  it("shortens a link at once, and lengthens it only on the asker's own answer to a card", async () => {
    const f = await setup();
    expect((await f.call({ action: "set_validity", page_id: f.mine, days: 7 })).status).toBe(200);
    expect(f.link(f.mine)!.expiresAt).toBe(f.state.now + 7 * DAY);
    expect(f.rows).toHaveLength(0);
    const asked = await f.call({ action: "set_validity", page_id: f.mine, days: 90 });
    expect(asked.text).toContain("card");
    expect(f.link(f.mine)!.expiresAt).toBe(f.state.now + 7 * DAY);
    expect(f.rows.at(-1)!.card).toMatchObject({ tool: "page_links", options: ["Confirm", "Cancel"], fixedOptions: true, publicLinkRequest: { action: "set_validity" } });
    for (const other of [BIA, BOSS, null]) expect(f.answer("allow", other)).toMatchObject({ status: 403 });
    expect(f.link(f.mine)!.expiresAt).toBe(f.state.now + 7 * DAY);
    expect(f.answer("allow")).toMatchObject({ status: 200, body: { outcome: "allowed-once" } });
    expect(f.link(f.mine)!.expiresAt).toBe(f.state.now + 90 * DAY);
    expect(f.answer("allow")).toMatchObject({ status: 200, body: { alreadySettled: true } });
    // No date at all is the widest there is.
    await f.call({ action: "set_validity", page_id: f.mine, days: 0 });
    expect(f.rows).toHaveLength(2);
    expect(f.answer("deny")).toMatchObject({ body: { outcome: "rejected" } });
    expect(f.link(f.mine)!.expiresAt).toBe(f.state.now + 90 * DAY);
    expect((await f.call({ action: "set_validity", page_id: f.mine, days: 12 })).status).toBe(400);
  });

  it("switches links off at once and on only by card, for who manages the server", async () => {
    const f = await setup();
    expect((await f.call({ action: "switch_off" })).status).toBe(403);
    expect((await f.call({ action: "switch_off" }, { actor: BOSS })).status).toBe(200);
    expect(f.state.switched).toEqual([[false, expect.any(String)]]);
    expect((await f.call({ action: "switch_on" })).status).toBe(403);
    await f.call({ action: "switch_on" }, { actor: BOSS });
    expect(f.state.on).toBe(false);
    expect(f.answer("allow", ANA)).toMatchObject({ status: 403 });
    expect(f.answer("allow", BOSS)).toMatchObject({ body: { outcome: "allowed-once" } });
    expect(f.state.switched.at(-1)).toEqual([true, `id-${BOSS}`]);
  });

  it("does nothing on a yes given after the asker lost the permission", async () => {
    const f = await setup();
    f.state.on = false;
    await f.call({ action: "switch_on" }, { actor: BOSS });
    f.state.managers.clear();
    expect(f.answer("allow", BOSS)).toMatchObject({ body: { outcome: "rejected" } });
    expect(f.state.on).toBe(false);
  });

  it("only sees and cuts in a turn with nobody there, and does nothing for a turn with no person", async () => {
    const f = await setup();
    const unattended = { unattended: true };
    for (const body of [{ action: "set_validity", page_id: f.mine, days: 7 }, { action: "new_address", page_id: f.mine }]) {
      expect((await f.call(body, unattended)).status).toBe(403);
    }
    expect((await f.call({ action: "switch_on" }, { actor: BOSS, ...unattended })).status).toBe(403);
    expect(f.rows).toHaveLength(0);
    expect((await f.call({ action: "list" }, unattended)).status).toBe(200);
    expect((await f.call({ action: "switch_off" }, { actor: BOSS, ...unattended })).status).toBe(200);
    expect((await f.call({ action: "remove", page_id: f.mine }, unattended)).status).toBe(200);
    expect((await f.call({ action: "list" }, { actor: null })).status).toBe(403);
  });
});
