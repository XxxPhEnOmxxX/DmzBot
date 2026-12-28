// The Studio's operations on the real server in server mode (2026-12-27-85): previewed, applied with a yes and undone by
// a person at the screen.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { studioViewSchema, type StudioView } from "../../shared/studio.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-studio-operations-")), dump = join(folder, "spawn.json");
let server: IdentityServer;
let owner: string, rui: string, lia: string, pay: string, tax: string, bot: string;

const call = async (cookie: string, method: string, path: string, body?: unknown) => {
  const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
  return { status, body: answer as any };
};
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await call(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body;
};
const studio = async (cookie: string): Promise<StudioView> => studioViewSchema.parse(await ok(cookie, "GET", "/api/studio"));
const parentOf = async (node: string) => (await studio(owner)).places.find((place) => place.node === node)?.parent;
const texts = (lines: { text: string }[]) => lines.map((line) => line.text).join("\n");
const move = (group: string) => [{ op: "move_bot", bot, group }];

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: join(folder, "release") }, { features: { skillsLibrary: true } });
  owner = server.ownerCookie();
  rui = server.cookieFor([]);
  lia = server.cookieFor([]);
  const { id } = (await ok(rui, "GET", "/api/identity/me")).person;
  const unit = async (name: string) => (await ok(owner, "POST", "/api/org/units", { name })).unit.id as string;
  [pay, tax] = [await unit("Contas"), await unit("Fiscal")];
  for (const group of [pay, tax]) await ok(owner, "PUT", `/api/org/units/${group}/people/${id}`, { role: "responsible" });
  bot = (await ok(owner, "POST", "/api/bots", { name: "Conciliador" })).bot.id;
  await ok(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: pay });
  for (const name of ["notas", "planilha"]) {
    await ok(owner, "POST", "/api/mcp/servers", { name, command: process.execPath, args: ["--version"] });
    await ok(owner, "PATCH", `/api/mcp/servers/${name}`, { enabled: true });
  }
  await ok(owner, "PUT", "/api/resource-grants/mcp/planilha", { scope: "bots", bots: [], groups: [pay] });
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("moving a bot from the screen", () => {
  it("shows the responsible what it gives and takes, waits for their yes, and is undone", async () => {
    const seen = await ok(rui, "POST", "/api/studio/preview", { operations: move(tax) });
    expect(seen).toMatchObject({ confirm: true, undoable: true });
    expect(texts(seen.losses)).toContain("planilha");
    expect(await parentOf(`bot:${bot}`)).toBe(`unit:${pay}`);

    expect(await call(rui, "POST", "/api/studio/apply", { operations: move(tax) })).toMatchObject({ status: 409, body: { code: "confirm", preview: { mark: seen.mark } } });
    await ok(owner, "PUT", "/api/resource-grants/mcp/notas", { scope: "bots", bots: [], groups: [tax] });
    const changed = await call(rui, "POST", "/api/studio/apply", { operations: move(tax), mark: seen.mark });
    expect(changed).toMatchObject({ status: 409, body: { code: "changed", error: expect.any(String) } });
    expect(texts(changed.body.preview.gains)).toContain("notas");

    const done = await ok(rui, "POST", "/api/studio/apply", { operations: move(tax), mark: changed.body.preview.mark });
    expect(done).toEqual({ change: expect.any(String), undoable: true });
    expect(await parentOf(`bot:${bot}`)).toBe(`unit:${tax}`);
    expect(await call(lia, "POST", `/api/studio/changes/${done.change}/undo`)).toMatchObject({ status: 404 });
    await ok(rui, "POST", `/api/studio/changes/${done.change}/undo`);
    expect(await parentOf(`bot:${bot}`)).toBe(`unit:${pay}`);
    expect(await call(rui, "POST", `/api/studio/changes/${done.change}/undo`)).toMatchObject({ status: 409, body: { code: "undone" } });
  }, 60_000);

  it("is refused to who may not, and to a script", async () => {
    expect((await call(lia, "POST", "/api/studio/preview", { operations: move(tax) })).status).toBeGreaterThanOrEqual(403);
    expect(await call(rui, "POST", "/api/studio/apply", { operations: [{ op: "create_group", name: "Sul" }] })).toMatchObject({ status: 403, body: { code: "denied" } });
    expect(await call(owner, "POST", "/api/studio/apply", { operations: [{ op: "move_bot" }] })).toMatchObject({ status: 400, body: { code: "invalid" } });
  });
});

const leads = async (group: string) => ((await ok(owner, "GET", "/api/org")).units as { id: string; coordinatorId?: string }[]).find((one) => one.id === group)?.coordinatorId ?? null;
const moved = async (cookie: string, group: string): Promise<string> => {
  const { mark } = await ok(cookie, "POST", "/api/studio/preview", { operations: move(group) });
  return (await ok(cookie, "POST", "/api/studio/apply", { operations: move(group), mark })).change;
};

describe("taking back, from the screen, a move of the bot that coordinated its group", () => {
  // Whoever may put a bot back in a group may choose its coordinator too, as the permissions stand: the notice for who may
  // not is proved in operations.test.ts and changes.test.ts.
  it("makes it the coordinator again, for the responsible and for who manages the bots", async () => {
    for (const cookie of [rui, server.cookieFor(["bots.manage"])]) {
      await ok(owner, "PUT", `/api/org/units/${pay}/coordinator`, { botId: bot });
      const change = await moved(cookie, tax);
      expect(await leads(pay)).toBeNull();
      expect(await ok(cookie, "POST", `/api/studio/changes/${change}/undo`)).toEqual({});
      expect([await parentOf(`bot:${bot}`), await leads(pay)]).toEqual([`unit:${pay}`, bot]);
    }
  }, 60_000);

  it("does not take the place of a bot chosen since", async () => {
    await ok(owner, "PUT", `/api/org/units/${pay}/coordinator`, { botId: bot });
    const other = (await ok(owner, "POST", "/api/bots", { name: "Substituto" })).bot.id as string;
    await ok(owner, "PUT", `/api/bots/${other}/unit`, { unitId: pay });
    const change = await moved(owner, tax);
    await ok(owner, "PUT", `/api/org/units/${pay}/coordinator`, { botId: other });
    expect(await call(owner, "POST", `/api/studio/changes/${change}/undo`)).toMatchObject({ status: 409, body: { code: "stale" } });
    expect(await leads(pay)).toBe(other);
    await ok(owner, "PUT", `/api/org/units/${pay}/coordinator`, { botId: null });
    await moved(owner, pay);
  }, 60_000);
});

describe("arranging from the screen", () => {
  it("is the same order for everyone, and stays with a responsible's branch", async () => {
    const order = async (cookie: string) => (await studio(cookie)).places.filter((place) => place.node.startsWith("unit:") && place.parent === "company").sort((a, b) => a.order! - b.order!).map((place) => [place.node, place.side]);
    const first = [{ op: "arrange", node: `unit:${tax}`, parent: "company", after: null, side: "left" }];
    expect(await call(rui, "POST", "/api/studio/apply", { operations: first })).toMatchObject({ status: 403, body: { code: "denied" } });
    await ok(owner, "POST", "/api/studio/apply", { operations: first });
    for (const cookie of [owner, lia]) expect(await order(cookie)).toEqual([[`unit:${tax}`, "left"], [`unit:${pay}`, undefined]]);
    await ok(rui, "POST", "/api/studio/apply", { operations: [{ op: "arrange", node: `bot:${bot}`, parent: `unit:${pay}`, after: null }] });
  });
});

describe("resources, tools left out and pauses from the screen", () => {
  const apply = async (cookie: string, operation: object) => {
    const { mark } = await ok(cookie, "POST", "/api/studio/preview", { operations: [operation] });
    return ok(cookie, "POST", "/api/studio/apply", { operations: [operation], mark });
  };
  const tool = async (name: string) => (await studio(owner)).items.find((item) => item.holder === `bot:${bot}` && item.family === "mcp" && item.name === name);
  const state = async (node: string) => (await studio(owner)).nodes.find((one) => one.id === node)?.state;

  it("releases to a group, blocks in the bot without touching the release, and unblocks", async () => {
    const release = { op: "release_resource", family: "mcp", name: "notas", node: `unit:${pay}` };
    expect(await call(rui, "POST", "/api/studio/preview", { operations: [release] })).toMatchObject({ status: 403 });
    expect(await call(owner, "POST", "/api/studio/apply", { operations: [release] })).toMatchObject({ status: 409, body: { code: "confirm" } });
    expect(await call(owner, "POST", "/api/studio/apply", { operations: [release, ...move(tax)] })).toMatchObject({ status: 400, body: { code: "mixed" } });
    await apply(owner, release);
    expect((await tool("notas"))?.origin).toEqual({ kind: "inherited", from: `unit:${pay}` });

    const block = { op: "set_bot_servers", bot, server: "notas", blocked: true };
    await ok(rui, "POST", "/api/studio/apply", { operations: [block] });
    expect((await tool("notas"))?.origin.kind).toBe("blocked");
    expect((await tool("planilha"))?.origin.kind).toBe("inherited");
    expect((await ok(owner, "GET", "/api/resource-grants")).grants["mcp:notas"].groups).toContain(pay);
    // Who edits the bot takes it out; giving it back takes managing connections.
    const back = [{ ...block, blocked: false }], { mark } = await ok(rui, "POST", "/api/studio/preview", { operations: back });
    expect(await call(rui, "POST", "/api/studio/apply", { operations: back, mark })).toMatchObject({ status: 403, body: { code: "denied" } });
    await apply(owner, { ...block, blocked: false });
    expect((await tool("notas"))?.origin.kind).toBe("inherited");
    const rows = (await ok(owner, "GET", "/api/admin-activity")).entries as { action: string; changed?: string[] }[];
    expect(rows.filter((row) => row.action === "bot.update" && row.changed?.includes("mcpServers"))).toHaveLength(2);
  }, 60_000);

  it("leaves an app out of the bot, through a restart, and gives it back as it was", async () => {
    const levels = async () => ((await ok(owner, "GET", "/api/bots")).bots as { id: string; connectorScopes?: unknown; connectorTools?: unknown }[]).find((one) => one.id === bot)!;
    // The server's own email is the app every bot reaches with nothing connected.
    const block = { op: "set_bot_app", bot, app: "email", blocked: true };
    await ok(owner, "PATCH", `/api/bots/${bot}`, { connectorScopes: { apps: { email: "write" } } });
    await ok(owner, "PATCH", `/api/bots/${bot}`, { connectorTools: { email: { tools: "*" } } });
    expect(await call(lia, "POST", "/api/studio/apply", { operations: [block] })).toMatchObject({ status: 404 });
    await ok(rui, "POST", "/api/studio/apply", { operations: [block] });
    // Off, with what it had remembered beside it: an app nothing is remembered of comes back only reading.
    const left = { apps: {}, off: { email: { level: "write" } } };
    expect((await levels()).connectorScopes).toEqual(left);
    await server.restart();
    expect((await levels()).connectorScopes, "a restart gives nothing back").toEqual(left);
    expect(await call(rui, "POST", "/api/studio/apply", { operations: [{ ...block, blocked: false }] })).toMatchObject({ status: 409, body: { code: "confirm", preview: { confirm: true } } });
    // Who edits the bot takes it out; giving it back takes managing connections.
    const back = [{ ...block, blocked: false }], { mark } = await ok(rui, "POST", "/api/studio/preview", { operations: back });
    expect(await call(rui, "POST", "/api/studio/apply", { operations: back, mark })).toMatchObject({ status: 403, body: { code: "denied" } });
    await apply(owner, { ...block, blocked: false });
    expect((await levels()).connectorScopes, "nothing stays remembered of an app that is on").toEqual({ apps: { email: "write" } });
    const rows = (await ok(owner, "GET", "/api/admin-activity")).entries as { action: string; changed?: string[] }[];
    // Set once by its route, then blocked and unblocked here.
    expect(rows.filter((row) => row.action === "bot.update" && row.changed?.includes("connectorScopes"))).toHaveLength(3);
  }, 120_000);

  it("leaves a group's skill out of the bot alone, and turns its own on only with the text read", async () => {
    const text = (name: string) => `---\nname: ${name}\ndescription: Confere.\n---\nConfira duas vezes.\n`;
    const skillOf = async (name: string, who = owner) => (await studio(who)).items.find((item) => item.holder === `bot:${bot}` && item.family === "skill" && item.name === name);
    const set = (skill: string, blocked: boolean) => ({ op: "set_bot_skill", bot, skill, blocked });
    await ok(owner, "POST", "/api/skills-library", { text: text("do-setor") });
    await ok(owner, "PATCH", "/api/skills-library/do-setor", { enabled: true });
    await ok(owner, "PATCH", "/api/skills-library/do-setor", { groups: [pay] });
    await ok(owner, "POST", `/api/bots/${bot}/skill-template`, { name: "propria", description: "Confere.", source: "written", text: text("propria"), enabled: false });

    expect(await skillOf("do-setor", rui)).toMatchObject({ origin: { kind: "inherited" }, can: [{ op: "set_bot_skill", allowed: true }] });
    expect(await call(lia, "POST", "/api/studio/apply", { operations: [set("do-setor", true)] })).toMatchObject({ status: 404 });
    const { change } = await ok(rui, "POST", "/api/studio/apply", { operations: [set("do-setor", true)] });
    expect((await skillOf("do-setor"))?.origin.kind).toBe("blocked");
    expect((await ok(owner, "GET", "/api/skills-library")).skills.find((one: { name: string }) => one.name === "do-setor")).toMatchObject({ enabled: true, groups: [pay] });
    await ok(rui, "POST", `/api/studio/changes/${change}/undo`);
    expect((await skillOf("do-setor"))?.origin.kind).toBe("inherited");

    const refused = await call(rui, "POST", "/api/studio/apply", { operations: [set("propria", false)] });
    expect(refused).toMatchObject({ status: 409, body: { code: "confirm" } });
    expect(refused.body.preview.shown.join()).toContain("Confira duas vezes.");
    expect((await skillOf("propria"))?.state).toBe("off");
    await apply(rui, set("propria", false));
    expect((await skillOf("propria"))?.state).toBeUndefined();
    const rows = (await ok(owner, "GET", "/api/admin-activity")).entries as { action: string; changed?: string[] }[];
    expect(rows.filter((row) => row.changed?.includes("do-setor")).map((row) => row.action).filter((action) => action.startsWith("skill."))).toEqual(["skill.update", "skill.delete"]);
  }, 60_000);

  // An undo gives back at once and asks nothing, so it is no way around who may give.
  it("lets another editor undo no app, server or skill somebody else took from the bot", async () => {
    const bia = server.cookieFor([]), { id } = (await ok(bia, "GET", "/api/identity/me")).person;
    await ok(owner, "PUT", `/api/org/units/${pay}/people/${id}`, { role: "responsible" });
    await ok(owner, "PATCH", `/api/bots/${bot}`, { connectorScopes: { apps: { email: "write" } }, connectorTools: null, mcpServers: null });
    await ok(owner, "POST", `/api/bots/${bot}/skill-template`, { name: "ligada", description: "Confere.", source: "written", text: "---\nname: ligada\ndescription: Confere.\n---\nConfira.\n", enabled: true });
    const off = async (family: string, name: string) => {
      if (family === "app") return !((await ok(owner, "GET", "/api/bots")).bots as { id: string; connectorScopes?: { apps: Record<string, string> } }[]).find((one) => one.id === bot)!.connectorScopes!.apps[name];
      const item = (await studio(owner)).items.find((one) => one.holder === `bot:${bot}` && one.family === family && one.name === name);
      return item?.origin.kind === "blocked" || item?.state === "off";
    };
    const cuts = [
      ["app", "email", { op: "set_bot_app", bot, app: "email", blocked: true }], ["mcp", "planilha", { op: "set_bot_servers", bot, server: "planilha", blocked: true }],
      ["skill", "ligada", { op: "set_bot_skill", bot, skill: "ligada", blocked: true }],
    ] as const;
    const others: unknown[] = [];
    for (const [family, name, cut] of cuts) for (const author of [owner, rui]) {
      const { change } = await ok(author, "POST", "/api/studio/apply", { operations: [cut] });
      expect(await off(family, name), `${name} is off`).toBe(true);
      const answer = await call(bia, "POST", `/api/studio/changes/${change}/undo`);
      others.push([name, answer.status, await off(family, name)]);
      if (answer.status >= 300) await ok(author, "POST", `/api/studio/changes/${change}/undo`);
      expect(await off(family, name), `${name} is back`).toBe(false);
    }
    expect(others).toEqual([["email", 403, true], ["email", 403, true], ["planilha", 403, true], ["planilha", 403, true], ["ligada", 409, true], ["ligada", 409, true]]);
  }, 120_000);

  it("pauses a group, which shows on the bots below", async () => {
    const pause = { op: "pause", node: `unit:${pay}`, paused: true };
    expect(await call(lia, "POST", "/api/studio/apply", { operations: [pause] })).toMatchObject({ status: 403 });
    const { change } = await ok(rui, "POST", "/api/studio/apply", { operations: [pause] });
    expect([await state(`unit:${pay}`), await state(`bot:${bot}`)]).toEqual(["paused", "paused"]);
    await ok(rui, "POST", `/api/studio/changes/${change}/undo`);
    expect([await state(`unit:${pay}`), await state(`bot:${bot}`)]).toEqual([undefined, undefined]);
  }, 60_000);
});

describe("the same operation by the screen and by the bot", () => {
  /** The person's own DmzBot in a turn they asked for, and what it proposes there. */
  async function turnOf(cookie: string, marker: string) {
    const botId = ((await ok(cookie, "GET", "/api/bots")).bots as { id: string; defaultBot?: unknown }[]).find((one) => one.defaultBot)!.id;
    const { threadId } = (await ok(cookie, "POST", `/api/bots/${botId}/tasks`, { title: marker })).task;
    rmSync(dump, { force: true });
    await ok(cookie, "POST", `/api/bots/${botId}/messages`, { text: marker, threadId });
    let raw = "";
    await vi.waitFor(() => {
      raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
      expect(raw).toContain(marker);
      expect(raw).toContain("DMZ_COMMS_TOKEN");
    }, { timeout: 30_000, interval: 100 });
    const authorization = `Bearer ${JSON.parse(raw).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}`;
    const propose = async (...org: object[]) => {
      const { status, body } = await server.answer("POST", "/api/internal/team-setup-requests", undefined, { authorization }, { fromBotId: botId, fromThreadId: threadId, plan: { reason: "Asked", org } });
      return { status, body: body as any };
    };
    const catalog = async () => (await server.answer("GET", "/api/internal/team-setup-catalog", undefined, { authorization })).body;
    const undo = (requestId: string) => ok(cookie, "POST", `/api/threads/${threadId}/undo`, { requestId });
    const card = async (requestId: string) => ((await ok(cookie, "GET", `/api/threads/${threadId}/messages`)).messages as { card?: { requestId?: string; undone?: boolean; undoneNote?: string } }[]).find((one) => one.card?.requestId === requestId)?.card;
    return { botId, propose, catalog, undo, card };
  }
  const stored = <T>(read: (db: DatabaseSync) => T): T => {
    const db = new DatabaseSync(join(dirname(server.dumpPath), "identity.db"), { readOnly: true });
    try { return read(db); } finally { db.close(); }
  };
  const lastChange = () => stored((db) => ({ ...db.prepare('SELECT "by", via, bot_id, operations, undo FROM org_changes ORDER BY rowid DESC LIMIT 1').get() })) as Record<string, string | null>;
  const lastAudit = () => stored((db) => ({ ...db.prepare("SELECT * FROM audit ORDER BY rowid DESC LIMIT 1").get() })) as Record<string, unknown>;

  it("leaves the same structure, change and audit, telling only the way it came", async () => {
    const { botId, propose } = await turnOf(owner, "same operation");
    const seen = async (by: "screen" | "bot", group: string) => {
      const operation = { op: "change_group", group, label: "Loja", name: `Setor ${group.slice(0, 4)}` };
      if (by === "screen") await ok(owner, "POST", "/api/studio/apply", { operations: [operation] });
      else expect(await propose(operation)).toMatchObject({ status: 201, body: { applied: true } });
      const unit = ((await ok(owner, "GET", "/api/org")).units as { id: string; label: string }[]).find((one) => one.id === group);
      const { via, bot_id, ...change } = lastChange(), { actor, event, target, details } = lastAudit();
      const plain = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll(group, "GROUP").replaceAll(group.slice(0, 4), "GROU"));
      return { label: unit?.label, via, bot: bot_id, same: plain({ change, audit: { actor, event, target, details } }) };
    };
    const made = async () => (await ok(owner, "POST", "/api/org/units", { name: "Igual" })).unit.id as string;
    const one = await made(), first = await seen("screen", one);
    await ok(owner, "DELETE", `/api/org/units/${one}`);
    const second = await seen("bot", await made());
    expect([first.via, first.bot, second.via, second.bot]).toEqual(["screen", null, "bot", botId]);
    expect([first.label, second.label]).toEqual(["Loja", "Loja"]);
    expect(second.same).toEqual(first.same);
  }, 90_000);

  it("makes the bot coordinate again when the card's Undo returns it, and when the screen undoes what the bot did", async () => {
    await ok(owner, "PUT", `/api/org/units/${pay}/coordinator`, { botId: bot });
    const mover = server.cookieFor(["bots.manage"]), { propose, undo, card } = await turnOf(mover, "take it out");
    const takeOut = async () => {
      const { status, body } = await propose({ op: "move_bot", bot, group: "none" });
      expect([status, body.applied], JSON.stringify(body)).toEqual([201, true]);
      expect(await leads(pay)).toBeNull();
      return body.requestId as string;
    };
    const asked = await takeOut();
    await undo(asked);
    expect([await parentOf(`bot:${bot}`), await leads(pay)]).toEqual([`unit:${pay}`, bot]);
    expect((await card(asked))?.undone).toBe(true);

    await takeOut();
    const change = stored((db) => String(db.prepare("SELECT id FROM org_changes ORDER BY rowid DESC LIMIT 1").get()!.id));
    await ok(mover, "POST", `/api/studio/changes/${change}/undo`);
    expect([await parentOf(`bot:${bot}`), await leads(pay)]).toEqual([`unit:${pay}`, bot]);
    expect(stored((db) => db.prepare("SELECT undone_at FROM org_changes WHERE id = ?").get(change)!.undone_at)).not.toBeNull();
  }, 90_000);

  it("arranges for everyone, telling the open map", async () => {
    const { propose } = await turnOf(owner, "arrange for me");
    const stream = server.stream(lia);
    await stream.waitFor((one) => one.event === "hello");
    expect(await propose({ op: "arrange", node: `unit:${pay}`, parent: "company", side: "right" })).toMatchObject({ status: 201, body: { applied: true } });
    await stream.waitFor((one) => one.event === "studio", 10_000);
    stream.close();
    expect((await studio(lia)).places.find((place) => place.node === `unit:${pay}`)).toMatchObject({ order: 0, side: "right" });
    expect(lastChange()).toMatchObject({ via: "bot" });
  }, 90_000);

  it("is refused by both to who may not", async () => {
    const { propose } = await turnOf(rui, "not mine to do");
    for (const operation of [{ op: "create_group", name: "Sul" }, { op: "arrange", node: `unit:${pay}`, parent: "company", after: null }]) {
      expect((await call(rui, "POST", "/api/studio/apply", { operations: [operation] })).status).toBe(403);
      expect((await propose(operation)).status).toBe(403);
    }
  }, 90_000);

  it("tells who doesn't see a bot nothing of it, by both", async () => {
    // Who only holds the structure manages a group nobody answers for, and still sees none of its bots.
    const keeper = server.cookieFor(["org.manage"]);
    const orphan = (await ok(owner, "POST", "/api/org/units", { name: "Sem dono" })).unit.id as string;
    await ok(owner, "PUT", `/api/org/units/${orphan}/people/${(await ok(lia, "GET", "/api/identity/me")).person.id}`, { role: "member" });
    const secret = (await ok(owner, "POST", "/api/bots", { name: "Reservado" })).bot.id as string;
    await ok(owner, "PATCH", `/api/bots/${secret}`, { visibility: { people: [] } });
    const placed = await call(owner, "PUT", `/api/bots/${secret}/unit`, { unitId: orphan });
    expect(placed.status, JSON.stringify(placed.body)).toBeLessThan(300);
    expect((await studio(keeper)).nodes.map((node) => node.name)).not.toContain("Reservado");

    const { propose, catalog } = await turnOf(keeper, "what is there");
    expect(JSON.stringify(await catalog())).toContain("Sem dono");
    expect(JSON.stringify(await catalog())).not.toContain("Reservado");
    for (const operation of [(bot: string) => ({ op: "move_bot", bot, group: orphan }), (bot: string) => ({ op: "set_coordinator", group: orphan, bot })]) {
      expect(await propose(operation("Reservado"))).toEqual(await propose(operation("Inexistente")));
      const screen = async (bot: string) => call(keeper, "POST", "/api/studio/apply", { operations: [operation(bot)] });
      expect(await screen("Reservado")).toEqual(await screen("Inexistente"));
    }
  }, 90_000);

  it("names what a group brings only to who may read it, by both", async () => {
    const keeper = server.cookieFor(["org.manage"]), lias = (await ok(lia, "GET", "/api/identity/me")).person.id as string;
    const unit = async (name: string) => (await ok(owner, "POST", "/api/org/units", { name })).unit.id as string;
    const [above, below] = [await unit("Acima"), await unit("Abaixo")];
    await ok(owner, "PUT", `/api/org/units/${below}/people/${lias}`, { role: "member" });
    const inside = (await ok(owner, "POST", "/api/bots", { name: "Discreto", visibility: { people: [] } })).bot.id as string;
    await ok(owner, "PUT", `/api/bots/${inside}/unit`, { unitId: below });
    await ok(owner, "PUT", "/api/resource-grants/mcp/planilha", { scope: "bots", bots: [], groups: [pay, above] });
    const enters = { op: "change_group", group: below, parent: above };

    const open = await ok(keeper, "POST", "/api/studio/preview", { operations: [enters] });
    expect(open).toMatchObject({ hidden: true });
    const { body: hers } = await (await turnOf(keeper, "put it above")).propose(enters);
    expect(hers).toMatchObject({ applied: false, state: "pending" });
    for (const said of [open, hers]) expect(JSON.stringify(said)).not.toMatch(/planilha|Discreto/);
    expect(hers.detail).toContain("something you can't see");
    const { body: owners } = await (await turnOf(owner, "put it above too")).propose(enters);
    expect(owners.detail).toMatch(/Discreto.*planilha/);
    expect(owners.detail).not.toContain("can't see");
    // The question of the groups page before the same move.
    const asked = `/api/org/units/${below}/gains?parent=${above}`;
    expect(await ok(keeper, "GET", asked)).toEqual({ gains: [], hidden: true });
    expect(await ok(owner, "GET", asked)).toEqual({ gains: ["planilha"], hidden: false });
    expect(await ok(keeper, "GET", `/api/org/units/${above}/gains?parent=${tax}`)).toEqual({ gains: [], hidden: false });
  }, 90_000);
});
