// The links between agents as operations of the Studio, on the real server in server mode (2026-12-27-88): previewed,
// applied with a yes, undone, and kept in the history also when a route or a conversation made them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { nodeId, studioViewSchema, type StudioView } from "../../shared/studio.ts";
import { personKeyOf } from "../person-key.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string, rui: string, lia: string, gil: string, pay: string, tax: string, till: string, desk: string, stock: string;

const call = async (cookie: string, method: string, path: string, body?: unknown) => {
  const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
  return { status, body: answer as any };
};
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await call(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body;
};
const preview = (cookie: string, operation: object) => call(cookie, "POST", "/api/studio/preview", { operations: [operation] });
const apply = async (cookie: string, operation: object) => {
  const seen = await ok(cookie, "POST", "/api/studio/preview", { operations: [operation] });
  return ok(cookie, "POST", "/api/studio/apply", { operations: [operation], mark: seen.mark });
};
const studio = async (cookie: string): Promise<StudioView> => studioViewSchema.parse(await ok(cookie, "GET", "/api/studio"));
const lines = async (cookie: string) => (await studio(cookie)).links;
const between = () => ({ op: "create_agent_link", from: { kind: "group", id: pay }, to: { kind: "group", id: tax } });
const listed = async (cookie: string) => (await ok(cookie, "GET", "/api/agent-links")).links as any[];
const history = () => server.database((db) => db.prepare("SELECT via, operations FROM org_changes ORDER BY at, rowid").all()
  .map((row) => ({ via: String(row.via), ops: JSON.parse(String(row.operations)) as { op: string }[] })).filter((one) => one.ops[0]!.op.endsWith("_link")));
const texts = (seen: any) => [...seen.lines, ...[...seen.gains, ...seen.losses].map((one: { text: string }) => one.text)].join("\n");

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  [rui, lia, gil] = [server.cookieFor([]), server.cookieFor([]), server.cookieFor([])];
  const unit = async (name: string) => (await ok(owner, "POST", "/api/org/units", { name })).unit.id as string;
  [pay, tax] = [await unit("Contas"), await unit("Fiscal")];
  const id = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person.id as string;
  await ok(owner, "PUT", `/api/org/units/${pay}/people/${await id(rui)}`, { role: "responsible" });
  await ok(owner, "PUT", `/api/org/units/${tax}/people/${await id(lia)}`, { role: "responsible" });
  [till, desk] = [(await ok(owner, "POST", "/api/bots", { name: "Caixa" })).bot.id, (await ok(owner, "POST", "/api/bots", { name: "Balcão" })).bot.id];
  for (const [group, bot] of [[pay, till], [tax, desk]]) {
    await ok(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: group });
    await ok(owner, "PUT", `/api/org/units/${group}/coordinator`, { botId: bot });
  }
  // Who asks in the last case: a shared bot its manager sees, as the web asks of the one who sets it asking.
  stock = (await ok(owner, "POST", "/api/bots", { name: "Estoque" })).bot.id;
  await ok(owner, "PUT", `/api/bots/${stock}/unit`, { unitId: tax });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("a link asked for on the map", () => {
  it("says in a whole sentence what each ability lets the asking end do", async () => {
    const seen = (await preview(rui, { ...between(), can: ["ask", "work", "notify"] })).body;
    for (const sentence of ["Contas will be able to ask Fiscal questions.", "Contas will be able to ask Fiscal to do work.", "Contas will be able to send Fiscal notices."]) expect(JSON.stringify(seen)).toContain(sentence);
  });

  it("between two groups waits for the other side when only who asks asks, and is refused to who is neither", async () => {
    expect(await preview(gil, between())).toMatchObject({ status: 403 });
    const seen = (await preview(rui, between())).body;
    expect(seen).toMatchObject({ confirm: true, undoable: true, gains: [{ family: "link", meaning: "routed" }] });
    expect(texts(seen)).toMatch(/Fiscal/);
    expect(await listed(rui), "a preview writes nothing").toEqual([]);
    expect(await call(rui, "POST", "/api/studio/apply", { operations: [between()] })).toMatchObject({ status: 409, body: { code: "confirm" } });
    const done = await ok(rui, "POST", "/api/studio/apply", { operations: [between()], mark: seen.mark });
    expect(done).toEqual({ change: expect.any(String), undoable: true });
    expect((await listed(lia))[0]).toMatchObject({ standing: { status: "pending" } });
    expect(await preview(rui, between())).toMatchObject({ status: 409, body: { code: "exists" } });
    await ok(rui, "POST", `/api/studio/changes/${done.change}/undo`);
    expect(await listed(rui)).toEqual([]);
    expect(history().map(({ via, ops }) => [via, ops[0]!.op])).toEqual([["screen", "create_agent_link"]]);
  }, 60_000);

  it("holds at once from who answers, narrows without a yes, widens and resumes with one, and is undone with nothing released", async () => {
    const made = await apply(lia, between());
    expect(made.undoable).toBe(true);
    const [line] = await lines(lia);
    expect(line).toMatchObject({ state: "active", from: `unit:${pay}`, to: `unit:${tax}` });
    expect(line!.can.map(({ op }) => op).sort()).toEqual(["change_agent_link", "end_agent_link", "pause_agent_link"]);
    const link = line!.id.slice("link:".length);
    expect((await preview(gil, { op: "end_agent_link", link })).status, "a link one does not see answers as one that is not there").toBe(404);
    expect((await preview(owner, { op: "end_agent_link", link: "nope" })).status).toBe(404);
    expect((await preview(lia, { op: "change_agent_link", link, released: { sources: ["gmail"] } })).status).toBe(400);
    expect((await preview(lia, { ...between(), released: {} })).status).toBe(400);

    const widen = (await preview(lia, { op: "change_agent_link", link, can: ["ask", "work"] })).body;
    expect(widen).toMatchObject({ confirm: true });
    expect((await preview(lia, { op: "change_agent_link", link, can: ["ask"], rounds: 3 })).body).toMatchObject({ confirm: false });
    await ok(owner, "PUT", "/api/agent-links/settings", { policy: "admin" });
    expect(await call(lia, "POST", "/api/studio/apply", { operations: [{ op: "change_agent_link", link, can: ["ask", "work"] }], mark: widen.mark })).toMatchObject({ status: 409, body: { code: "changed" } });
    await ok(owner, "PUT", "/api/agent-links/settings", { policy: "owners" });

    await ok(lia, "POST", "/api/studio/apply", { operations: [{ op: "pause_agent_link", link }] });
    expect((await lines(lia))[0]!.state).toBe("paused");
    expect(await call(lia, "POST", "/api/studio/apply", { operations: [{ op: "resume_agent_link", link }] })).toMatchObject({ status: 409, body: { code: "confirm" } });
    await apply(lia, { op: "resume_agent_link", link });
    const ended = await ok(lia, "POST", "/api/studio/apply", { operations: [{ op: "end_agent_link", link }] });
    expect(await listed(lia)).toEqual([]);
    const undo = await ok(lia, "POST", `/api/studio/changes/${ended.change}/preview`);
    await ok(lia, "POST", `/api/studio/changes/${ended.change}/undo`, { mark: undo.mark });
    expect(await listed(lia)).toMatchObject([{ can: ["ask"], reads: [] }]);
    expect(history().slice(-1)[0]!.ops[0]!.op).toBe("end_agent_link");
    await ok(lia, "POST", "/api/studio/apply", { operations: [{ op: "end_agent_link", link: (await lines(lia))[0]!.id.slice(5) }] });
  }, 90_000);

  it("to a shared bot is for who manages it, and what a route does is kept in the history too", async () => {
    const asks = { op: "create_agent_link", from: { kind: "bot", id: stock }, to: { kind: "bot", id: desk } };
    expect((await preview(rui, asks)).status).toBe(403);
    await apply(lia, asks);
    expect((await lines(lia))[0]).toMatchObject({ state: "active", from: `bot:${stock}`, to: `bot:${desk}` });
    const before = history().length;
    const id = (await listed(lia))[0]!.id;
    await ok(lia, "POST", `/api/agent-links/${id}/pause`);
    await ok(lia, "POST", `/api/agent-links/${id}/end`);
    await ok(lia, "POST", "/api/agent-links", { toBot: desk, from: { kind: "bot", id: stock } });
    expect(history().slice(before).map(({ via, ops }) => [via, ops[0]!.op])).toEqual([["screen", "pause_agent_link"], ["screen", "end_agent_link"], ["screen", "create_agent_link"]]);
  }, 60_000);

  it("is drawn only to what the reader sees, each destination with whether it may be and why not", async () => {
    const targets = async (cookie: string, from: string) => call(cookie, "GET", `/api/studio/link-targets?from=${encodeURIComponent(from)}`);
    const to = (body: any, node: string) => body.targets.find((one: { node: string }) => one.node === node);
    const mine = (await targets(rui, `unit:${pay}`)).body;
    expect(to(mine, `unit:${tax}`)).toEqual({ node: `unit:${tax}`, allowed: true, operation: between() });
    expect(to(mine, `unit:${pay}`), "nothing is linked to itself").toBeUndefined();
    const theirs = to((await targets(gil, `unit:${pay}`)).body, `unit:${tax}`);
    expect(theirs).toEqual({ node: `unit:${tax}`, allowed: false, reason: expect.any(String) });
    expect(theirs.reason).not.toMatch(/Contas|Fiscal|Caixa|Balc/);
    expect(to((await targets(lia, `bot:${stock}`)).body, `bot:${desk}`), "one that is there already").toEqual({ node: `bot:${desk}`, allowed: false, reason: expect.any(String) });
    await ok(lia, "POST", `/api/agent-links/${(await listed(lia))[0]!.id}/end`);
    const shared = (await targets(lia, `bot:${stock}`)).body;
    expect(to(shared, `bot:${desk}`)).toMatchObject({ allowed: true, operation: { op: "create_agent_link", from: { kind: "bot", id: stock }, to: { kind: "bot", id: desk } } });
    expect(to(shared, `bot:${till}`), "a bot the reader does not see is not listed").toBeUndefined();
    expect((await targets(lia, `bot:${till}`)).status).toBe(404);
    // Security: a person's own agent is never offered; the person stands for it.
    const own = (await studio(owner)).nodes.filter((node) => node.kind === "bot").map((node) => node.id);
    const bots = (await ok(owner, "GET", "/api/bots")).bots as { id: string; defaultBot?: { person?: string } }[];
    const personal = bots.filter((bot) => bot.defaultBot?.person && own.includes(`bot:${bot.id}`)).map((bot) => `bot:${bot.id}`);
    expect(personal, "the reading has one").not.toEqual([]);
    expect((await targets(owner, `bot:${stock}`)).body.targets.filter((one: { node: string }) => personal.includes(one.node))).toEqual([]);
  }, 60_000);

  it("both ways is two links under one preview and one yes, and one undo takes both", async () => {
    for (const link of await listed(lia)) await ok(lia, "POST", `/api/agent-links/${link.id}/end`);
    const both = { ...between(), bothWays: true };
    const seen = (await preview(rui, both)).body;
    expect(seen).toMatchObject({ confirm: true, undoable: true, gains: [{ family: "link" }, { family: "link" }] });
    const before = history().length;
    const done = await ok(rui, "POST", "/api/studio/apply", { operations: [both], mark: seen.mark });
    expect((await listed(rui)).length).toBe(2);
    expect(history().slice(before).map(({ ops }) => ops.map(({ op }) => op))).toEqual([["create_agent_link", "create_agent_link"]]);
    const undo = await ok(rui, "POST", `/api/studio/changes/${done.change}/preview`);
    await ok(rui, "POST", `/api/studio/changes/${done.change}/undo`, { mark: undo.mark });
    expect(await listed(rui)).toEqual([]);
    // One direction that may not be refuses both: nothing is left half made.
    await apply(rui, between());
    expect(await preview(rui, both)).toMatchObject({ status: 409, body: { code: "exists" } });
    expect((await listed(rui)).length).toBe(1);
    await ok(rui, "POST", `/api/agent-links/${(await listed(rui))[0].id}/end`);
  }, 60_000);
});

describe("a link of the administration made on the map", () => {
  const rows = () => server.database((db) => db.prepare("SELECT origin, reader_id, can, state, from_id, to_id FROM agent_links WHERE state <> 'ended'").all() as Record<string, string>[]);
  const me = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person as { id: string };
  const personNode = async (cookie: string) => nodeId("person", personKeyOf((await me(cookie)).id));
  const targets = async (cookie: string, from: string) => (await ok(cookie, "GET", `/api/studio/link-targets?from=${encodeURIComponent(from)}`)).targets as any[];
  const endAll = async () => {
    for (const link of await listed(owner)) await apply(owner, { op: "end_agent_link", link: link.id });
  };

  it("reaches a person, with notices alone at first, read by who is asked, and only for who administers", async () => {
    await endAll();
    // Rui must find another person on the map, or nothing would be offered to them whatever the rule.
    await ok(owner, "PUT", `/api/org/units/${pay}/people/${(await me(gil)).id}`, { role: "member" });
    expect((await studio(rui)).nodes.map((node) => node.id)).toContain(await personNode(gil));
    const [from, to] = [await personNode(rui), await personNode(lia)];
    const asked = { op: "create_agent_link", from: { kind: "person", id: (await me(rui)).id }, to: { kind: "person", id: (await me(lia)).id }, administration: true };
    expect((await targets(owner, from)).find((one) => one.node === to)).toEqual({ node: to, allowed: true, operation: asked });
    expect((await targets(rui, from)).filter((one) => one.node.startsWith("person:")), "no person is offered to who does not administer").toEqual([]);
    expect((await preview(rui, asked)).status).toBe(403);
    expect((await preview(owner, { ...asked, administration: undefined })).status, "never by not saying so").toBe(403);
    // From one's own node too: between people's agents the screen invites nobody (Q793).
    const mine = { op: "create_agent_link", from: { kind: "person", id: (await me(owner)).id }, to: asked.to };
    expect((await preview(owner, mine)).status, "one's own node, without the administration").toBe(403);
    expect(texts((await preview(owner, asked)).body)).toContain("reads what is asked and answered; you see only the terms.");
    await apply(owner, asked);
    expect(rows()).toMatchObject([{ origin: "administration", reader_id: asked.to.id, state: "active", can: "notify" }]);
  }, 90_000);

  // Delegation of 2026-12-31: who reads left the group, and who made it still administers.
  it("is taken over when its reader no longer answers, saying who reads from then on", async () => {
    await endAll();
    await apply(owner, { ...between(), administration: true });
    const link = (await listed(owner))[0];
    expect(link.actions).toEqual(["limit", "pause", "end"]);
    const [was, next] = [(await me(lia)).id, (await me(gil)).id];
    await ok(owner, "PUT", `/api/org/units/${tax}/people/${next}`, { role: "responsible" });
    await ok(owner, "PUT", `/api/org/units/${tax}/people/${was}`, { role: "member" });
    try {
      const stopped = (await listed(owner))[0];
      expect(stopped.actions).toEqual(["accept", "limit", "pause", "end"]);
      expect(stopped.nextReader).toEqual({ name: expect.stringMatching(/./) });
      await ok(owner, "POST", `/api/agent-links/${link.id}/accept`);
      expect(rows()).toMatchObject([{ reader_id: next, state: "active" }]);
      // Taking it over opens nothing of what passes: the terms, and no way to a word of it (ADR 0038, item 2).
      const mine = (await listed(owner))[0];
      expect(["conversation", "exchange", "history", "running", "refusals", "writes"].filter((key) => key in mine)).toEqual([]);
      for (const route of ["exchange", "requests"]) expect((await call(owner, "GET", `/api/agent-links/${link.id}/${route}`)).status, route).toBeOneOf([403, 404]);
    } finally {
      await ok(owner, "PUT", `/api/org/units/${tax}/people/${was}`, { role: "responsible" });
    }
  }, 90_000);

  it("refuses in words that say whose the link is, and that nobody would read it", async () => {
    await endAll();
    await apply(owner, { ...between(), administration: true });
    const link = (await listed(owner))[0].id;
    expect(await preview(lia, { op: "end_agent_link", link })).toMatchObject({ status: 403, body: { error: "This link belongs to the administration: only an administrator changes or ends it." } });
    await endAll();
    const empty = (await ok(owner, "POST", "/api/org/units", { name: "Deserted" })).unit.id as string;
    const asked = { op: "create_agent_link", from: { kind: "group", id: pay }, to: { kind: "group", id: empty }, administration: true };
    expect(await preview(owner, asked)).toMatchObject({ status: 409, body: { error: "Nobody active is responsible for Deserted, so nobody can read what would pass. Choose someone responsible first." } });
  }, 90_000);

  // G23: a bot without “Teamwork” keeps the link it is given and cannot send over it.
  it("warns before the yes that the bot asking cannot send, until it is connected", async () => {
    await endAll();
    const asked = { op: "create_agent_link", from: { kind: "bot", id: till }, to: { kind: "person", id: (await me(lia)).id }, administration: true };
    const teamwork = async (op: string) => { await apply(owner, { op, bot: till, items: ["teamwork"] }); };
    await teamwork("disconnect_bot");
    try {
      expect((await preview(owner, asked)).body.warnings).toEqual([{ code: "no-teamwork", group: "", bot: till }]);
    } finally {
      await teamwork("connect_bot");
    }
    expect((await preview(owner, asked)).body.warnings).toBeUndefined();
  }, 90_000);

  it("asks a yes for rounds above the installation's on a link that keeps no number of its own", async () => {
    await endAll();
    await apply(owner, { ...between(), administration: true });
    const link = (await listed(owner))[0].id, change = (rounds: number) => preview(owner, { op: "change_agent_link", link, rounds });
    expect((await change(100)).body).toMatchObject({ confirm: true });
    expect((await change(2)).body).toMatchObject({ confirm: false });
  }, 90_000);

  it("says who administers may also ask it themselves, when the line leaves their own node", async () => {
    await endAll();
    const [mine, to] = [await personNode(owner), await personNode(lia)];
    expect((await targets(owner, mine)).find((one) => one.node === to)).toMatchObject({ allowed: true, mayAsk: true });
  }, 60_000);

  it("between two groups one does not answer for is the administration's, and undoing its end makes it so again", async () => {
    await endAll();
    const made = (await targets(owner, `unit:${pay}`)).find((one) => one.node === `unit:${tax}`);
    expect(made.operation).toEqual({ ...between(), administration: true });
    await apply(owner, made.operation);
    expect(rows()).toMatchObject([{ origin: "administration", state: "active" }]);
    const ended = await ok(owner, "POST", "/api/studio/apply", { operations: [{ op: "end_agent_link", link: (await listed(owner))[0].id }] });
    expect(rows()).toEqual([]);
    const undo = await ok(owner, "POST", `/api/studio/changes/${ended.change}/preview`);
    await ok(owner, "POST", `/api/studio/changes/${ended.change}/undo`, { mark: undo.mark });
    expect(rows()).toMatchObject([{ origin: "administration", state: "active" }]);
  }, 90_000);
});
