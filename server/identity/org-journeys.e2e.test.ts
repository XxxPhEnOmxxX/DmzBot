// The acceptance of the groups on the real server (2026-12-13-11 F10): the three examples of the spec, its journey in
// order, and the invariants of "Segurança e operação" no other test covered. Fake engine, synthetic people.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Json = Record<string, any>;
type Turn = { threadId: string; token: string };

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const folder = mkdtempSync(join(tmpdir(), "dmz-org-journeys-"));
const dump = join(folder, "spawn.json"), release = join(folder, "release");
let server: IdentityServer;
/** `structure` changes the structure and nothing else; `owner` is the server's owner. */
let owner: string, structure: string;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  structure = server.cookieFor(["org.manage"]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

const api = (cookie: string, method: string, path: string, body?: unknown) => server.answer(method, path, cookie, {}, body ?? {});
const status = async (cookie: string, method: string, path: string, body?: unknown) => (await api(cookie, method, path, body)).status;
const ok = async (cookie: string, method: string, path: string, body?: unknown): Promise<Json> => {
  const answer = await api(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const person = async () => {
  const cookie = server.cookieFor([]);
  return { cookie, ...((await ok(cookie, "GET", "/api/identity/me")).person as { id: string; email: string }) };
};
/** The key a bot's access list names a person by. */
const keyOf = async (email: string) => ((await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
const unit = async (name: string, parentId?: string) => ((await ok(structure, "POST", "/api/org/units", { name, ...(parentId ? { parentId } : {}) })).unit as { id: string }).id;
const put = (by: string, unitId: string, who: { id: string }, role: "member" | "responsible") => api(by, "PUT", `/api/org/units/${unitId}/people/${who.id}`, { role });
const makeBot = async (name: string, unitId?: string) => {
  const id = ((await ok(owner, "POST", "/api/bots", withOnly({ name }, "teamwork", "setup"))).bot as { id: string }).id;
  if (unitId) await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId });
  return id;
};
const botsOf = async (cookie: string) => (await ok(cookie, "GET", "/api/bots")).bots as { id: string; yourAccess?: string; defaultBot?: unknown }[];
const sees = async (cookie: string, botId: string) => (await botsOf(cookie)).find((one) => one.id === botId);
const talk = async (cookie: string, botId: string, title: string) => ((await ok(cookie, "POST", `/api/bots/${botId}/tasks`, { title })).task as { threadId: string }).threadId;
const reads = (cookie: string, threadId: string) => status(cookie, "GET", `/api/threads/${threadId}/messages`);

/** The turn the server has just started for the text `marker`, with the token its tools call with. */
async function launched(marker: string): Promise<Turn> {
  let raw = "";
  await vi.waitFor(() => {
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    expect(raw).toContain("DMZ_COMMS_TOKEN");
  }, { timeout: 30_000, interval: 100 });
  const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
  return { threadId: seen.cwd.split("/").pop()!, token: seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN };
}
const call = (turn: Turn, method: string, path: string, body?: unknown) => server.answer(method, `/api/internal/${path}`, undefined, { authorization: `Bearer ${turn.token}` }, body);
const propose = (turn: Turn, botId: string, ...org: unknown[]) => call(turn, "POST", "team-setup-requests", { fromBotId: botId, fromThreadId: turn.threadId, plan: { reason: "Asked", org } });
const reachable = async (turn: Turn) => ((await call(turn, "GET", "agents")).body.bots as { id: string }[]).map((one) => one.id);
async function settle(turn: Turn) {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await call(turn, "GET", "agents")).status).toBe(401), { timeout: 30_000, interval: 100 });
  rmSync(release);
}
const say = async (cookie: string, botId: string, text: string) => {
  const threadId = await talk(cookie, botId, text);
  rmSync(dump, { force: true });
  await ok(cookie, "POST", `/api/bots/${botId}/messages`, { text, threadId });
  return launched(text);
};
/** Runs a routine of this person on this bot: a turn with nobody in the conversation. */
async function unattended(cookie: string, botId: string, marker: string) {
  const later = { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 };
  const { routine } = await ok(cookie, "POST", "/api/routines", { name: marker, prompt: `${marker} now`, botId, enabled: true, schedule: later });
  rmSync(dump, { force: true });
  await ok(cookie, "POST", `/api/routines/${(routine as { id: string }).id}/run`);
  return { routineId: (routine as { id: string }).id, turn: await launched(`${marker} now`) };
}
const units = async (cookie: string) => (await ok(cookie, "GET", "/api/org")).units as { id: string; name: string; parentId: string | null; people?: unknown[] }[];

// Spec, example 1.
describe("a team of five with no hierarchy", () => {
  it("works by individual access without a group, and two groups side by side ask for no root and no responsible", async () => {
    const [ana, bia] = [await person(), await person()];
    const bot = await makeBot("Agenda");
    await ok(owner, "PUT", `/api/bots/${bot}/access`, { everyone: "none", people: { [await keyOf(ana.email)]: "chat" } });
    const asBefore = async () => {
      expect(await sees(ana.cookie, bot)).toMatchObject({ yourAccess: "chat" });
      expect(await sees(bia.cookie, bot)).toBeUndefined();
    };
    await asBefore();
    const sales = await unit("Vendas"), support = await unit("Suporte");
    expect((await units(structure)).filter((one) => [sales, support].includes(one.id)).map((one) => [one.name, one.parentId, one.people?.length ?? 0]))
      .toEqual([["Vendas", null, 0], ["Suporte", null, 0]]);
    await asBefore();
  }, 90_000);
});

// Spec, the journey, in its order.
describe("the journey of the spec", () => {
  it("runs from the structure to the member who leaves", async () => {
    const gina = await person(), ana = await person(), beto = await person(), caio = await person(), diego = await person();
    // Olívia holds what an administrator's profile does; who only changes the structure puts no member in a group with a
    // responsible.
    const olivia = server.cookieFor(["org.manage", "bots.manage"]);
    // Olívia makes "Sul" and "Financeiro" inside it, names Gina and puts Ana and Beto in.
    const south = await unit("Sul"), money = await unit("Financeiro", south);
    expect((await put(olivia, south, gina, "responsible")).status).toBe(200);
    for (const who of [ana, beto]) expect((await put(olivia, money, who, "member")).status).toBe(200);
    // The bot starts in "Sul": putting a bot that is in no group into one takes bots.manage (ADR 0014).
    const bot = await makeBot("Contas", south);
    for (const who of [ana, beto]) expect(await sees(who.cookie, bot)).toBeUndefined();
    // Gina answers for "Sul", so she moves it down; Ana and Beto talk to it at once, Caio does not see it.
    expect(await status(gina.cookie, "PUT", `/api/bots/${bot}/unit`, { unitId: money })).toBe(200);
    for (const who of [ana, beto]) expect(await sees(who.cookie, bot)).toMatchObject({ yourAccess: "chat" });
    const anas = await talk(ana.cookie, bot, "Da Ana"), betos = await talk(beto.cookie, bot, "Do Beto");
    expect(await reads(ana.cookie, anas)).toBe(200);
    expect(await sees(caio.cookie, bot)).toBeUndefined();
    // Gina edits the bot and puts Diego in; she gives Caio nothing of his own and reads nothing of Ana's.
    expect(await status(gina.cookie, "PATCH", `/api/bots/${bot}`, { title: "Contas a pagar" })).toBe(200);
    expect((await put(gina.cookie, money, diego, "member")).status).toBe(200);
    expect(await sees(diego.cookie, bot)).toMatchObject({ yourAccess: "chat" });
    expect(await status(gina.cookie, "PUT", `/api/bots/${bot}/access`, { everyone: "none", people: { [await keyOf(caio.email)]: "chat" } })).toBe(403);
    expect(await reads(gina.cookie, anas)).toBe(404);
    // Neither the administrator nor whoever only changes the structure reads anybody's conversation.
    for (const who of [olivia, structure]) for (const thread of [anas, betos]) expect(await reads(who, thread)).toBe(404);
    // Beto leaves and loses at once what came from the group.
    const stream = server.stream(beto.cookie);
    await stream.waitFor((one) => one.event === "hello");
    expect(await status(gina.cookie, "DELETE", `/api/org/units/${money}/people/${beto.id}`)).toBe(200);
    await stream.closed();
    expect(await sees(beto.cookie, bot)).toBeUndefined();
    expect(await reads(beto.cookie, betos)).toBe(404);
  }, 120_000);

  it("opens nobody's personal memory to the responsible or to who changes the structure", async () => {
    const gina = await person(), ana = await person();
    const group = await unit("Reserva");
    expect((await put(structure, group, gina, "responsible")).status).toBe(200);
    expect((await put(gina.cookie, group, ana, "member")).status).toBe(200);
    const bot = await makeBot("Cofre", group);
    const words = "Ana prefers tangerine envelopes.";
    await ok(ana.cookie, "PUT", `/api/bots/${bot}/memory/mine/file`, { text: words });
    const layer = (await ok(ana.cookie, "GET", `/api/bots/${bot}/memory/mine`)).botId as string;
    expect(JSON.stringify(await ok(ana.cookie, "GET", `/api/bots/${bot}/memory/mine/file`))).toContain("tangerine");
    // Gina manages the bot, so its own memory, journal and history are hers to open: none of them holds Ana's words.
    for (const path of ["memory", "memory/file", "memory/journal", "memory/mine", "memory/mine/file", "memory/mine/journal", "overview", "history"]) {
      const answer = await api(gina.cookie, "GET", `/api/bots/${bot}/${path}`);
      expect([path, answer.status]).toEqual([path, 200]);
      expect(JSON.stringify(answer.body), path).not.toContain("tangerine");
    }
    for (const who of [gina.cookie, structure]) {
      const answer = await api(who, "GET", `/api/bots/${layer}/memory/file`);
      expect(answer.status).not.toBe(200);
      expect(JSON.stringify(answer.body)).not.toContain("tangerine");
    }
    expect(await status(structure, "GET", `/api/bots/${bot}/memory/mine/file`)).not.toBe(200);
  }, 90_000);
});

// Spec, example 2.
describe("a service desk with queues", () => {
  const conversations = async (cookie: string, botId: string) => {
    const bot = ((await ok(cookie, "GET", "/api/bots")).bots as { id: string; tasks: { threadId: string; openedBy?: { kind: string } }[] }[]).find((one) => one.id === botId);
    return (bot?.tasks ?? []).filter((task) => task.openedBy?.kind === "channel").map((task) => task.threadId);
  };

  it("shows a queue's subjects to its attendants and its supervisor, who sees nothing of the other queue", async () => {
    const supervisor = server.cookieFor(["webhooks.create"]), other = server.cookieFor(["webhooks.create"]);
    const idOf = async (cookie: string) => ({ id: ((await ok(cookie, "GET", "/api/identity/me")).person as { id: string }).id });
    const attendant = await person(), extra = await person();
    const queue = async (name: string, lead: string) => {
      const group = await unit(name);
      expect((await put(structure, group, await idOf(lead), "responsible")).status).toBe(200);
      const bot = await makeBot(`Fila ${name}`, group);
      const nodes = flow.nodes.map(({ needs: _needs, ...node }) => (node.type === "wait" ? { ...node, ms: 500 } : node));
      const edits = [{ channel: { name, unit: group } }, ...nodes.map((add) => ({ add })), ...flow.links.map((link) => ({ link })), ...["north-team", "south-team"].map((slot) => ({ slot, to: { unit: group } }))];
      const { id, revision } = (await ok(lead, "POST", "/api/event-channels", { edits })).channel as { id: string; revision: number };
      const { secret } = await ok(lead, "POST", `/api/event-channels/${id}/secret`, { revision, confirmed: true });
      await ok(lead, "POST", `/api/event-channels/${id}/state`, { to: "on", revision, confirmed: true });
      const body = JSON.stringify({ event: "NoteAdded", eventId: `${name}-1`, sentAt: "2026-12-23T12:00:00Z", note: { text: "Called back.", createdAt: "2026-12-23T12:00:00Z", order: { id: 1, status: "new", assigneeId: null, region: "north" } } });
      const port = Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]) + 1;
      expect((await fetch(`http://127.0.0.1:${port}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret as string, "content-type": "application/json" }, body })).status).toBe(202);
      let thread = "";
      await vi.waitFor(async () => { thread = (await conversations(lead, bot))[0] ?? ""; expect(thread).not.toBe(""); }, { timeout: 30_000, interval: 200 });
      return { group, bot, thread };
    };
    const first = await queue("Primeira", supervisor), second = await queue("Segunda", other);
    expect((await put(supervisor, first.group, attendant, "member")).status).toBe(200);
    for (const cookie of [supervisor, attendant.cookie]) {
      expect(await reads(cookie, first.thread)).toBe(200);
      expect(await reads(cookie, second.thread)).toBe(404);
      expect(await sees(cookie, second.bot)).toBeUndefined();
    }
    // The supervisor puts attendants in and looks after the bots of their own queue, and only of it.
    expect((await put(supervisor, first.group, extra, "member")).status).toBe(200);
    expect(await reads(extra.cookie, first.thread)).toBe(200);
    expect((await put(supervisor, second.group, extra, "member")).status).toBe(403);
    expect(await status(supervisor, "PATCH", `/api/bots/${first.bot}`, { title: "Primeira linha" })).toBe(200);
    expect(await status(supervisor, "PATCH", `/api/bots/${second.bot}`, { title: "Invadida" })).not.toBe(200);
    for (const botId of [first.bot, second.bot]) await api(owner, "POST", `/api/bots/${botId}/interrupt`);
    writeFileSync(release, "");
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    rmSync(release);
  }, 180_000);
});

// Spec, example 3.
describe("a team of bots only, in the background", () => {
  it("talks with nobody in a conversation, changes nothing of the structure, and the responsible sees the refusal", async () => {
    const cookie = server.cookieFor(["routines.create"]);
    const lead = { cookie, id: ((await ok(cookie, "GET", "/api/identity/me")).person as { id: string }).id };
    const group = await unit("Retaguarda");
    expect((await put(structure, group, lead, "responsible")).status).toBe(200);
    const bots: string[] = [];
    for (const name of ["Retaguarda um", "Retaguarda dois", "Retaguarda três", "Retaguarda quatro"]) bots.push(await makeBot(name, group));
    await ok(lead.cookie, "PUT", `/api/org/units/${group}/coordinator`, { botId: bots[0] });
    const { routineId, turn } = await unattended(lead.cookie, bots[0]!, "BACKGROUND");
    expect(await reachable(turn)).toEqual(expect.arrayContaining(bots.slice(1)));
    const create = await propose(turn, bots[0]!, { op: "create_group", name: "Outra" });
    expect(create.status, JSON.stringify(create.body)).toBeGreaterThanOrEqual(400);
    const write = await propose(turn, bots[0]!, { op: "set_group_context", group: "Retaguarda", text: "Planted by nobody." });
    expect(write.status, JSON.stringify(write.body)).toBeGreaterThanOrEqual(400);
    await settle(turn);
    expect((await units(structure)).map((one) => one.name)).not.toContain("Outra");
    expect((await ok(lead.cookie, "GET", `/api/org/units/${group}/context`)).text).toBe("");
    const cards = (await ok(lead.cookie, "GET", `/api/threads/${turn.threadId}/messages`)).messages as { card?: { orgRequest?: unknown } }[];
    expect(cards.some((one) => one.card?.orgRequest)).toBe(false);
    const followed = await ok(lead.cookie, "GET", `/api/automations/${routineId}/activity`);
    expect((followed.events as { type: string }[]).map((one) => one.type)).toContain("mandate-refused");
  }, 120_000);
});

describe("the invariants of the groups", () => {
  it("opens no bot of other readers, however open the groups are and whoever coordinates", async () => {
    const here = await unit("Aberto"), there = await unit("Fechado");
    const keeper = await person(), reader = await person();
    expect((await put(structure, here, keeper, "responsible")).status).toBe(200);
    expect((await put(structure, there, keeper, "responsible")).status).toBe(200);
    expect((await put(keeper.cookie, there, reader, "member")).status).toBe(200);
    const asking = await makeBot("Vitrine", here), private_ = await makeBot("Cofre dois", there);
    await ok(owner, "PUT", `/api/bots/${asking}/access`, { everyone: "chat", people: {} });
    for (const [group, botId] of [[here, asking], [there, private_]]) await ok(structure, "PUT", `/api/org/units/${group}/coordinator`, { botId });
    await ok(owner, "PUT", "/api/org/reach", { reach: "open" });
    const turn = await say(owner, asking, "who can you ask");
    expect(await reachable(turn)).not.toContain(private_);
    await settle(turn);
    await ok(owner, "PUT", "/api/org/reach", { reach: "coordinators" });
  }, 90_000);

  it("audits the structure with neither an address nor a group's text", async () => {
    const who = await person();
    const group = await unit("Auditado");
    expect((await put(structure, group, who, "responsible")).status).toBe(200);
    await ok(who.cookie, "PUT", `/api/org/units/${group}/context`, { text: "Marmalade opens the vault." });
    const lines = ((await ok(server.cookieFor(["audit.view"]), "GET", "/api/identity/audit?limit=100")).events as { event: string }[]).filter((line) => line.event.startsWith("org."));
    expect(lines.map((line) => line.event)).toEqual(expect.arrayContaining(["org.unit-created", "org.person-set", "org.context-changed", "org.bot-moved", "org.coordinator-changed", "org.reach-changed"]));
    expect(JSON.stringify(lines)).not.toContain("@");
    expect(JSON.stringify(lines)).not.toContain("Marmalade");
  }, 60_000);
});
