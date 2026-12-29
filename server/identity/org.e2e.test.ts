// The groups on the real server in server mode (ADR 0014; 2026-12-13-11 F2): the screen's routes and the person's DmzBot,
// with the person's authority, and a routine that may change nothing.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { seedIdentity } from "../testing/server-fixture.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-org-e2e-"));
const dump = join(folder, "spawn.json");
/** Lets the fake engine end its turn; an interrupt would also dismiss the open cards. */
const release = join(folder, "release");
const LATER = () => ({ type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 });
let server: IdentityServer;
let owner: string, gina: string, caio: string;

type Turn = { threadId: string; token: string; env: Record<string, string> };
type Card = { card?: { requestId: string; orgRequest?: unknown; autoApplied?: boolean; subtitle?: string } };
type Unit = { id: string; name: string; manages: boolean; people?: { name: string; role: string }[] };

const me = async (cookie: string) => (await server.answer("GET", "/api/identity/me", cookie)).body.person as { id: string; email: string };
const units = async (cookie: string) => (await server.answer("GET", "/api/org", cookie)).body.units as Unit[];
const messages = async (cookie: string, threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body.messages as Card[];

async function launched(marker: string): Promise<Turn> {
  let raw = "";
  await vi.waitFor(() => {
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    expect(raw).toContain("DMZ_COMMS_TOKEN");
  }, { timeout: 30_000, interval: 100 });
  const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
  const env = seen.mcpConfig.mcpServers.agents.env;
  return { threadId: seen.cwd.split("/").pop()!, token: env.DMZ_COMMS_TOKEN!, env };
}
const call = (turn: Turn, method: string, path: string, body?: unknown) => server.answer(method, `/api/internal/${path}`, undefined, { authorization: `Bearer ${turn.token}` }, body);
const propose = (turn: Turn, botId: string, ...org: unknown[]) => call(turn, "POST", "team-setup-requests", { fromBotId: botId, fromThreadId: turn.threadId, plan: { reason: "Asked", org } });
async function settle(turn: Turn) {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await call(turn, "GET", "agents")).status).toBe(401), { timeout: 30_000, interval: 100 });
  rmSync(release);
}
const say = async (cookie: string, botId: string, text: string) => {
  const threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, { title: text })).body.task as { threadId: string }).threadId;
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, cookie, {}, { text, threadId })).status).toBeLessThan(300);
  return launched(text);
};
const dmzBotOf = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as { id: string; defaultBot?: unknown }[]).find((bot) => bot.defaultBot)!.id;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  gina = server.cookieFor([]);
  caio = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("groups on the server", () => {
  let south: string;

  it("takes the tree and a responsible from the structure's holder, and gives a member nothing but reading", async () => {
    const made = await server.answer("POST", "/api/org/units", owner, {}, { name: "Sul" });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    south = (made.body.unit as { id: string }).id;
    expect((await server.answer("PUT", `/api/org/units/${south}/people/${(await me(gina)).id}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await server.answer("POST", "/api/org/units", gina, {}, { name: "X" })).status).toBe(403);
    expect((await units(caio)).map((unit) => [unit.name, unit.manages, unit.people])).toEqual([["Sul", false, undefined]]);
  }, 60_000);

  it("shows the responsible's DmzBot the group tools, adds with the person's yes and undoes a removal", async () => {
    const dmzBot = await dmzBotOf(gina);
    const turn = await say(gina, dmzBot, "who is in my groups");
    expect(turn.env).toMatchObject({ DMZ_ORG: "1", DMZ_TEAM_TOOLS: "0" });
    const listed = await call(turn, "GET", "team-setup-catalog");
    expect(listed.body).toMatchObject({ groups: [{ id: south, name: "Sul" }] });
    expect((await propose(turn, dmzBot, { op: "create_group", name: "Y" })).status).toBe(403);
    const asked = await propose(turn, dmzBot, { op: "add_person", group: "Sul", person: (await me(caio)).email });
    expect(asked, JSON.stringify(asked.body)).toMatchObject({ status: 201, body: { state: "pending" } });
    expect((await units(owner))[0]!.people!.map((one) => one.role)).toEqual(["responsible"]);
    await settle(turn);
    const card = (await messages(gina, turn.threadId)).find((message) => message.card?.orgRequest)!.card!;
    expect(card.subtitle).toContain((await me(caio)).email);
    const yes = await server.answer("POST", `/api/threads/${turn.threadId}/respond`, gina, {}, { requestId: card.requestId, behavior: "allow" });
    expect(yes, JSON.stringify(yes.body)).toMatchObject({ status: 200, body: { outcome: "allowed-once" } });
    expect((await units(owner))[0]!.people!.map((one) => one.role)).toEqual(["responsible", "member"]);

    const second = await say(gina, dmzBot, "take him out");
    const removed = await propose(second, dmzBot, { op: "remove_person", group: "Sul", person: (await me(caio)).email });
    expect(removed, JSON.stringify(removed.body)).toMatchObject({ status: 201, body: { state: "applied" } });
    expect((await units(owner))[0]!.people).toHaveLength(1);
    await settle(second);
    const receipt = (await messages(gina, second.threadId)).findLast((message) => message.card?.orgRequest)!.card!;
    expect((await server.answer("POST", `/api/threads/${second.threadId}/undo`, gina, {}, { requestId: receipt.requestId })).status).toBe(200);
    expect((await units(owner))[0]!.people).toHaveLength(2);
  }, 120_000);

  it("puts a bot in a group on the person's yes, which gives it to the group's people, and takes it out at once", async () => {
    const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Balcão" }, "teamwork"))).body.bot as { id: string }).id;
    const seen = async () => ((await server.answer("GET", "/api/bots", caio)).body.bots as { id: string }[]).some((one) => one.id === bot);
    const dmzBot = await dmzBotOf(owner);
    const turn = await say(owner, dmzBot, "give the south the counter bot");
    const asked = await propose(turn, dmzBot, { op: "move_bot", bot: "Balcão", group: "Sul" });
    expect(asked, JSON.stringify(asked.body)).toMatchObject({ status: 201, body: { state: "pending" } });
    expect(await seen()).toBe(false);
    await settle(turn);
    const card = (await messages(owner, turn.threadId)).find((message) => message.card?.orgRequest)!.card!;
    expect((await server.answer("POST", `/api/threads/${turn.threadId}/respond`, owner, {}, { requestId: card.requestId, behavior: "allow" })).status).toBe(200);
    expect(await seen()).toBe(true);
    const activity = async () => ((await server.answer("GET", "/api/admin-activity?what=all&limit=100", owner)).body.entries as { action: string; target?: { id?: string }; before?: { unitId?: string | null }; after?: { unitId?: string | null } }[])
      .filter((row) => row.action === "unit.update" && row.target?.id === bot).map((row) => [row.before?.unitId, row.after?.unitId]);
    await vi.waitFor(async () => expect(await activity()).toEqual([[null, south]]));
    // Its overview names the group (F9: what it said of a department).
    const shown = await server.answer("GET", `/api/bots/${bot}/overview`, owner);
    expect(shown.status, JSON.stringify(shown.body).slice(0, 300)).toBe(200);
    expect((shown.body as { reaches?: string[] }).reaches, JSON.stringify(shown.body).slice(0, 300)).toContain("In the group Sul.");
    const movable = async (cookie: string) => ((await server.answer("GET", "/api/org", cookie)).body.movable ?? []) as { id: string; unitId: string | null }[];
    expect((await movable(owner)).find((one) => one.id === bot)).toMatchObject({ name: "Balcão", unitId: south });
    expect((await movable(owner)).some((one) => one.id === dmzBot)).toBe(false);
    expect(await movable(gina)).toEqual([{ id: bot, name: "Balcão", unitId: south }]);
    expect(await movable(caio)).toEqual([]);
    const second = await say(owner, dmzBot, "take the counter bot back");
    const removed = await propose(second, dmzBot, { op: "move_bot", bot, group: "none" });
    expect(removed, JSON.stringify(removed.body)).toMatchObject({ status: 201, body: { state: "applied" } });
    expect(await seen()).toBe(false);
    // Newest first, and one row per change: a plan that is only checked leaves none.
    await vi.waitFor(async () => expect(await activity()).toEqual([[south, null], [null, south]]));
    await settle(second);
  }, 120_000);

  it("writes a group's context a bot proposed only on the person's yes, and the group's bots read it next", async () => {
    const dmzBot = await dmzBotOf(gina);
    const bot = ((await server.answer("GET", "/api/org", owner)).body.movable as { id: string; name: string }[]).find((one) => one.name === "Balcão")!.id;
    expect((await server.answer("PUT", `/api/bots/${bot}/unit`, owner, {}, { unitId: south })).status).toBe(200);
    const turn = await say(gina, dmzBot, "tell the south bots when we open");
    expect((await call(turn, "GET", `team-setup-catalog?context_of=${south}`)).body).toMatchObject({ context: "" });
    const asked = await propose(turn, dmzBot, { op: "set_group_context", group: "Sul", text: "The south opens at nine." });
    expect(asked, JSON.stringify(asked.body)).toMatchObject({ status: 201, body: { state: "pending" } });
    expect(JSON.stringify(asked.body)).not.toContain("opens at nine");
    expect((await server.answer("GET", `/api/org/units/${south}/context`, owner)).body).toMatchObject({ text: "" });
    await settle(turn);
    const card = (await messages(gina, turn.threadId)).find((message) => message.card?.orgRequest)!.card!;
    expect(card.subtitle).toContain("The south opens at nine.");
    const screen = server.stream(gina);
    await screen.waitFor((one) => one.event === "hello");
    expect((await server.answer("POST", `/api/threads/${turn.threadId}/respond`, gina, {}, { requestId: card.requestId, behavior: "allow" })).status).toBe(200);
    // The other windows hear of the text the yes wrote, though the structure did not move.
    expect((await screen.waitFor((one) => one.event === "org")).data).toMatchObject({ unitId: south });
    screen.close();
    const next = await say(owner, bot, "when do we open");
    expect((JSON.parse(readFileSync(dump, "utf8")) as { systemPrompt: string }).systemPrompt).toContain("The south opens at nine.");
    await settle(next);
    expect((await server.answer("PUT", `/api/bots/${bot}/unit`, owner, {}, { unitId: null })).status).toBe(200);
  }, 120_000);

  it("refuses a routine's run without a card, records it and tells its author", async () => {
    const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "teamwork"))).body.bot as { id: string }).id;
    const made = await server.answer("POST", "/api/routines", owner, {}, { name: "GROUPS", prompt: "GROUPS now", botId: bot, enabled: true, schedule: LATER() });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    rmSync(dump, { force: true });
    expect((await server.answer("POST", `/api/routines/${(made.body.routine as { id: string }).id}/run`, owner)).status).toBe(201);
    const turn = await launched("GROUPS now");
    const answer = await propose(turn, bot, { op: "create_group", name: "Rotina" });
    expect(answer, JSON.stringify(answer.body)).toMatchObject({ status: 409 }); // no mandate: refused at the door
    await settle(turn);
    expect((await units(owner)).map((unit) => unit.name)).toEqual(["Sul"]);
    expect((await messages(owner, turn.threadId)).some((message) => message.card?.orgRequest)).toBe(false);
    const log = JSON.parse(readFileSync(join(dirname(server.dumpPath), "automation-log.json"), "utf8")) as { events: { type: string }[] };
    expect(log.events.map((event) => event.type)).toContain("mandate-refused");
  }, 120_000);

  it("tells a bot whose list is empty that bots shared with different people are left out", async () => {
    const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Só dela" }, "teamwork"))).body.bot as { id: string }).id;
    expect((await server.answer("PUT", `/api/bots/${bot}/access`, owner, {}, { everyone: "none", people: { [personKeyOf((await me(gina)).id)]: "chat", [personKeyOf((await me(caio)).id)]: "chat" } })).status).toBe(200);
    const turn = await say(owner, bot, "who is there");
    const listed = await call(turn, "GET", "agents");
    await settle(turn);
    expect(listed.body).toEqual({ bots: [], apart: true });
  }, 120_000);

  it("lets a bot reach another group's bot as the installation and the coordinators say", async () => {
    const made = async (name: string, group: string) => {
      const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name }, "teamwork"))).body.bot as { id: string }).id;
      expect((await server.answer("PUT", `/api/bots/${bot}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
      expect((await server.answer("PUT", `/api/bots/${bot}/unit`, owner, {}, { unitId: group })).status).toBe(200);
      return bot;
    };
    const east = (await server.answer("POST", "/api/org/units", owner, {}, { name: "Leste" })).body.unit as { id: string };
    expect((await server.answer("PUT", `/api/org/units/${east.id}/people/${(await me(gina)).id}`, owner, {}, { role: "responsible" })).status).toBe(200);
    const asking = await made("Norte um", south), answering = await made("Leste um", east.id);
    const reached = async (marker: string) => {
      const turn = await say(owner, asking, marker);
      const ids = ((await call(turn, "GET", "agents")).body.bots as { id: string }[]).map((one) => one.id);
      await settle(turn);
      return ids.includes(answering);
    };
    expect(await reached("only coordinators cross")).toBe(false);
    expect((await server.answer("PUT", "/api/org/reach", gina, {}, { reach: "open" })).status).toBe(403);
    expect((await server.answer("PUT", "/api/org/reach", owner, {}, { reach: "open" })).status).toBe(200);
    expect(await reached("any group now")).toBe(true);
    expect((await server.answer("PUT", "/api/org/reach", owner, {}, { reach: "coordinators" })).status).toBe(200);
    for (const [unit, botId] of [[south, asking], [east.id, answering]]) {
      expect((await server.answer("PUT", `/api/org/units/${unit}/coordinator`, owner, {}, { botId })).status).toBe(200);
    }
    expect(await reached("both coordinate")).toBe(true);
    expect((await server.answer("PUT", "/api/org/reach", owner, {}, { reach: "closed" })).status).toBe(200);
    expect(await reached("closed to coordinators too")).toBe(false);
  }, 120_000);

  it("tells the open screens of every change, with the structure's version, and never a script's stream", async () => {
    const { token } = seedIdentity({ dataDir: dirname(server.dumpPath), people: [{ profile: "owner", email: "owner@example.test" }] })[0]!;
    type Frame = { version: number; unitId?: string };
    const version = async () => (await server.answer("GET", "/api/org", owner)).body.version as number;
    const open = async () => {
      const screen = server.stream(gina), script = server.stream("", "", { authorization: `Bearer ${token}` });
      for (const stream of [screen, script]) await stream.waitFor((one) => one.event === "hello");
      return { screen, script };
    };
    /** What a person's open screen hears of one write; a script's stream, opened beside it, hears nothing. */
    const heard = async (method: string, path: string, body: unknown, restarts = true): Promise<Frame> => {
      const { screen, script } = await open();
      const answer = await server.answer(method, path, owner, {}, body);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      const frame = (await screen.waitFor((one) => one.event === "org")).data as Frame;
      // A change of the structure also starts every stream over, so it is read again with what each may see now.
      if (restarts) for (const stream of [screen, script]) await stream.closed();
      expect(script.events.map((one) => one.event)).toContain("hello");
      expect(script.events.filter((one) => one.event === "org")).toEqual([]);
      screen.close();
      script.close();
      return frame;
    };

    const made = await heard("POST", "/api/org/units", { name: "Norte" });
    expect(made.version).toBe(await version());
    const north = ((await units(owner)).find((unit) => unit.name === "Norte"))!.id;
    const renamed = await heard("PATCH", `/api/org/units/${north}`, { label: "Loja" });
    expect(renamed.version).toBeGreaterThan(made.version);
    expect(await heard("PUT", `/api/org/units/${north}/context`, { text: "Abre às nove." }, false))
      .toMatchObject({ unitId: north, version: renamed.version });
    expect((await server.answer("PUT", `/api/org/units/${north}/context`, owner, {}, { text: "Abre às dez." })).status).toBe(200);
    const { previous } = (await server.answer("GET", `/api/org/units/${north}/context`, owner)).body as { previous: { version: number } };
    expect(await heard("PUT", `/api/org/units/${north}/context`, { undo: previous.version }, false))
      .toMatchObject({ unitId: north, version: renamed.version });
    const manned = await heard("PUT", `/api/org/units/${north}/people/${(await me(gina)).id}`, { role: "responsible" });
    expect(manned.version).toBeGreaterThan(renamed.version);

    const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Vitrine" }, "teamwork"))).body.bot as { id: string }).id;
    const moved = await heard("PUT", `/api/bots/${bot}/unit`, { unitId: north });
    expect(moved.version).toBeGreaterThan(manned.version);
    // Opening it to the subgroups moves nothing in the structure, and the screens that show the switch still follow.
    await heard("PUT", `/api/bots/${bot}/unit`, { unitId: north, subgroups: true });

    // A group's defaults move no version either, and a bot made straight into the group changes what it holds.
    expect(await heard("PUT", `/api/org/units/${north}/defaults`, { soul: "Atenda pelo nome." }, false)).toMatchObject({ unitId: north });
    const creating = await open();
    expect((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Caixa novo", unitId: north }, "teamwork"))).status).toBe(201);
    expect((await creating.screen.waitFor((one) => one.event === "org")).data).toHaveProperty("version");
    expect(creating.script.events.filter((one) => one.event === "org")).toEqual([]);
    creating.screen.close();
    creating.script.close();

    // A refused write changes nothing and tells nothing.
    const { screen } = await open();
    expect((await server.answer("PUT", `/api/org/units/${north}/context`, caio, {}, { text: "x" })).status).toBe(403);
    expect((await server.answer("POST", "/api/org/units", caio, {}, { name: "Oeste" })).status).toBe(403);
    await expect(screen.waitFor((one) => one.event === "org", 1_000)).rejects.toThrow();
  }, 180_000);

  it("tells a coordinator how many other groups it reaches, and names each teammate's group only in list_bots", async () => {
    const made = async (name: string) => {
      const unit = ((await server.answer("POST", "/api/org/units", owner, {}, { name })).body.unit as Unit).id;
      expect((await server.answer("PUT", `/api/org/units/${unit}/people/${(await me(gina)).id}`, owner, {}, { role: "member" })).status).toBe(200);
      const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: `${name} bot`, visibility: "everyone", unitId: unit }, "teamwork"))).body.bot as { id: string }).id;
      return { unit, bot };
    };
    expect((await server.answer("PUT", "/api/org/reach", owner, {}, { reach: "coordinators" })).status).toBe(200);
    const east = await made("East"), west = await made("West");
    const [maya] = seedIdentity({ dataDir: dirname(server.dumpPath), people: [{ profile: "member", email: "maya@example.test", name: "Maya Chen" }] });
    expect((await server.answer("PUT", `/api/org/units/${east.unit}/people/${maya!.person.id}`, owner, {}, { role: "responsible" })).status).toBe(200);
    for (const one of [east, west]) expect((await server.answer("PUT", `/api/org/units/${one.unit}/coordinator`, owner, {}, { botId: one.bot })).status).toBe(200);
    const promptOf = () => (JSON.parse(readFileSync(dump, "utf8")) as { systemPrompt: string }).systemPrompt;
    const listOf = async (botId: string) => {
      const turn = await say(owner, botId, "who is there");
      const prompt = promptOf();
      const answer = await call(turn, "GET", `agents?self=${botId}`);
      await settle(turn);
      return { prompt, peers: answer.body.bots as { id: string; group?: string; coordinator?: boolean }[] };
    };
    const inside = await listOf(east.bot);
    const line = /\n\nYou can reach \d+ other groups?; list_bots shows (?:it|them)\./u.exec(inside.prompt)?.[0];
    expect(line, "the coordinator's prompt carries the count").toBeDefined();
    expect(Buffer.byteLength(line!, "utf8")).toBeLessThan(64);
    expect(line).not.toContain("West");
    expect(inside.peers.find((peer) => peer.id === west.bot)).toMatchObject({ group: "West", coordinator: true });
    // The people of the bot's own group reach its prompt by the name they chose; one who chose none is left out.
    expect(inside.prompt).toContain("People in your group (East): Maya Chen (Lead).");

    const loose = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Loose", visibility: "everyone" }, "teamwork"))).body.bot as { id: string }).id;
    const outside = await listOf(loose);
    expect(outside.prompt).not.toContain("other group");
    expect(outside.prompt).not.toContain("People in your group");
    expect(outside.peers.length).toBeGreaterThan(0);
    expect(outside.peers.filter((peer) => peer.group !== undefined)).toEqual([]);
  }, 180_000);

  it("tells the open screens when a bot changes what bots of different groups reach", async () => {
    const dmzBot = await dmzBotOf(owner);
    const turn = await say(owner, dmzBot, "let every group talk");
    const screen = server.stream(owner);
    await screen.waitFor((one) => one.event === "hello");
    const answer = await call(turn, "POST", "app-settings", { fromBotId: dmzBot, fromThreadId: turn.threadId, action: "set", id: "org.botReach", value: "open" });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect((await screen.waitFor((one) => one.event === "org", 5_000)).data).toHaveProperty("version");
    screen.close();
    await settle(turn);
  }, 120_000);

  it("says which group a bot is in to whoever sees the bot, and who coordinates it to a signed-in person alone", async () => {
    const { token } = seedIdentity({ dataDir: dirname(server.dumpPath), people: [{ profile: "owner", email: "owner@example.test" }] })[0]!;
    const unit = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Oficina" })).body.unit as { id: string }).id;
    expect((await server.answer("PUT", `/api/org/units/${unit}/people/${(await me(gina)).id}`, owner, {}, { role: "member" })).status).toBe(200);
    const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Bancada" }, "teamwork"))).body.bot as { id: string }).id;
    expect((await server.answer("PUT", `/api/bots/${bot}/unit`, owner, {}, { unitId: unit })).status).toBe(200);
    const found = async (cookie: string, headers: Record<string, string> = {}) => ((await server.answer("GET", "/api/bots?messages=0", cookie, headers)).body.bots as { id: string; unitId?: string; unitSubgroups?: true }[]).find((one) => one.id === bot);
    expect(await found(gina)).toMatchObject({ unitId: unit });
    expect(await found(gina)).not.toHaveProperty("unitSubgroups");
    // Caio is in no group that has it, so sees neither the bot nor where it is.
    expect(await found(caio)).toBeUndefined();
    // A script's token reads which group a bot it lists is in (Q920), and not who coordinates it.
    const bearer = { authorization: `Bearer ${token}` };
    expect((await server.answer("PUT", `/api/org/units/${unit}/coordinator`, owner, {}, { botId: bot })).status).toBe(200);
    expect(await found(gina)).toMatchObject({ unitId: unit, leadIds: [bot] });
    expect(await found("", bearer)).toMatchObject({ unitId: unit });
    expect(await found("", bearer)).not.toHaveProperty("leadIds");
    const groups = async () => ((await server.answer("GET", "/api/org", "", bearer)).body.units as { id: string }[]).map((one) => one.id);
    expect(await groups()).toContain(unit);
    // A group with a bot can't be archived, so a listed bot is never in an archived one.
    expect((await server.answer("DELETE", `/api/org/units/${unit}`, owner)).status).toBe(409);
    // Taken out, the person's copy drops it.
    expect((await server.answer("PUT", `/api/bots/${bot}/unit`, owner, {}, { unitId: null })).status).toBe(200);
    expect(await found(owner)).not.toHaveProperty("unitId");
    expect(await found("", bearer)).not.toHaveProperty("unitId");
    // Empty, it is archived, and the token stops reading it.
    expect((await server.answer("DELETE", `/api/org/units/${unit}`, owner)).status).toBe(200);
    expect(await groups()).not.toContain(unit);
  }, 120_000);

  it("starts a person's stream over when their profile changes", async () => {
    const stream = server.stream(caio);
    await stream.waitFor((one) => one.event === "hello");
    const profiles = (await server.answer("GET", "/api/identity/profiles", owner)).body.profiles as { id: string; name: string; requiresCode: boolean; updatedAt: number }[];
    const { id, name, requiresCode, updatedAt } = profiles.find((one) => one.id === server.profileOf(caio))!;
    const changed = await server.answer("PATCH", `/api/identity/profiles/${id}`, owner, {}, { name, requiresCode, updatedAt, permissions: ["audit.view"] });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    await stream.closed();
  }, 60_000);
  it("opens the group's room to its people, and closes it to who leaves", async () => {
    const rita = server.cookieFor(["rooms.create", "bots.manage"]), caio = server.cookieFor([]);
    const west = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Oeste" })).body.unit as { id: string }).id;
    const put = async (cookie: string, role: string) => server.answer("PUT", `/api/org/units/${west}/people/${(await me(cookie)).id}`, owner, {}, { role });
    expect((await put(rita, "responsible")).status).toBe(200);
    expect((await put(caio, "member")).status).toBe(200);
    const open = (cookie: string) => server.answer("POST", "/api/groups/default", cookie, {}, { kind: "unit", unitId: west });
    expect((await open(rita)).status).toBe(400);
    const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Oeste um" }, "teamwork"))).body.bot as { id: string }).id;
    expect((await server.answer("PUT", `/api/bots/${bot}/unit`, owner, {}, { unitId: west })).status).toBe(200);
    // Managing the structure is not being in the group.
    expect((await open(owner)).status).toBe(404);
    const made = await open(rita);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const room = made.body.group as { id: string; threadId: string; memberIds: string[] };
    expect(room.memberIds).toEqual([bot]);
    const listed = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.groups as { id: string }[]).some((one) => one.id === room.id);
    const read = async (cookie: string) => (await server.answer("GET", `/api/threads/${room.threadId}/messages`, cookie)).status;
    const offered = async (cookie: string) => ((await server.answer("GET", "/api/org", cookie)).body.units as { id: string; room?: true }[]).find((one) => one.id === west)?.room === true;
    // Offered only where opening would be taken: of the group, and able to make rooms.
    expect([await offered(rita), await offered(caio), await offered(owner)]).toEqual([true, false, false]);
    expect([await listed(rita), await listed(caio), await listed(owner)]).toEqual([true, true, false]);
    expect([await read(caio), await read(owner)]).toEqual([200, 404]);
    expect((await server.answer("PATCH", `/api/groups/${room.id}`, rita, {}, { memberIds: [] })).status).toBe(409);
    const found = async (cookie: string) => JSON.stringify((await server.answer("GET", "/api/search?q=zebrafish", cookie)).body).includes(room.threadId);
    rmSync(dump, { force: true });
    expect((await server.answer("POST", `/api/groups/${room.id}/messages`, rita, {}, { text: "count the zebrafish" })).status).toBeLessThan(300);
    await settle(await launched("zebrafish"));
    expect([await found(caio), await found(owner)]).toEqual([true, false]);
    const stream = server.stream(caio);
    await stream.waitFor(() => true);
    expect((await server.answer("DELETE", `/api/org/units/${west}/people/${(await me(caio)).id}`, owner)).status).toBe(200);
    await stream.closed();
    expect(await found(caio)).toBe(false);
    expect([await listed(caio), await read(caio), await listed(rita)]).toEqual([false, 404, true]);
    expect((await server.answer("PUT", `/api/bots/${bot}/unit`, owner, {}, { unitId: null })).status).toBe(200);
    expect(await listed(rita)).toBe(false);
  }, 120_000);

  it("sets a group's coordinator through the group tool on the person's yes, and tells the open screens", async () => {
    const east = ((await server.answer("POST", "/api/org/units", owner, {}, { name: "Coordena" })).body.unit as { id: string }).id;
    expect((await server.answer("PUT", `/api/org/units/${east}/people/${(await me(gina)).id}`, owner, {}, { role: "responsible" })).status).toBe(200);
    const bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Chefe do turno" }, "teamwork"))).body.bot as { id: string }).id;
    expect((await server.answer("PUT", `/api/bots/${bot}/unit`, owner, {}, { unitId: east })).status).toBe(200);
    const coordinator = async () => ((await server.answer("GET", "/api/org", owner)).body.units as { id: string; coordinatorId?: string }[]).find((one) => one.id === east)?.coordinatorId ?? null;
    expect((await server.answer("PUT", "/api/org/reach", owner, {}, { reach: "coordinators" })).status).toBe(200);
    const dmzBot = await dmzBotOf(owner);
    // The card is asked whatever the bot's approval level: a change that widens reach is never applied by a level.
    expect((await server.answer("PATCH", `/api/bots/${dmzBot}`, owner, {}, { approvalMode: "auto" })).status).toBe(200);
    const turn = await say(owner, dmzBot, "make the shift bot coordinate");
    const asked = await propose(turn, dmzBot, { op: "set_coordinator", group: "Coordena", bot: "Chefe do turno" });
    expect(asked, JSON.stringify(asked.body)).toMatchObject({ status: 201, body: { state: "pending" } });
    expect(await coordinator()).toBeNull();
    await settle(turn);
    const card = (await messages(owner, turn.threadId)).find((message) => message.card?.orgRequest)!.card!;
    expect(card.subtitle).toContain("Chefe do turno will reach the bots of this group");
    const screen = server.stream(owner);
    await screen.waitFor((one) => one.event === "hello");
    expect((await server.answer("POST", `/api/threads/${turn.threadId}/respond`, owner, {}, { requestId: card.requestId, behavior: "allow" })).status).toBe(200);
    expect((await screen.waitFor((one) => one.event === "org")).data).toHaveProperty("version");
    screen.close();
    expect(await coordinator()).toBe(bot);
  }, 120_000);
});
