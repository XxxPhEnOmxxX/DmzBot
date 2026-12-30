// The bot's configuration, person by person, on the real server in server mode (2026-12-27-87): what the matrix says each
// profile sees and changes is what the routes answer, both ways. Where they part, the route is right and the spec changes.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { RunMessage } from "../../shared/skill-burger/layers.ts";
import { draftWorkflow } from "../../shared/skill-burger/draft.ts";
import { CONFIG_MATRIX, PROFILES, type Call, type ConfigRow, type Profile } from "../../src/testing/bot-config-matrix.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { connectorAccessDecision } from "../../shared/connector-scopes.ts";
import { appSwitchPatch } from "../../src/lib/bot-app-access.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { openWorkLines } from "../work-lines/lines.ts";

const BASE: Partial<Record<Profile, Permission[]>> = { manager: ["bots.manage"], connectors: ["connectors.manage"] };
const EVERYDAY: Permission[] = ["bots.trust", "routines.create", "webhooks.create"];
/** Each round gives everyone these besides their own, and asks the rows that need one of them. The last gives nothing. */
const ROUNDS: Permission[][] = [EVERYDAY, ["connectors.manage"], ["server.manage"], ["providers.manage"], []];

let server: IdentityServer, root: string, folder: string, count = 0;
const who = {} as Record<Profile, string>;
const known = {} as Record<Profile, Record<string, string>>;
const access: { everyone: string; people: Record<string, string> } = { everyone: "none", people: {} };
type Said = { sees: Set<Profile>; changes: Set<Profile>; broken: string[] };
/** What the routes answered, by round and row. */
const said = ROUNDS.map(() => new Map<string, Said>());

const send = (cookie: string, method: string, path: string, body?: unknown) => server.answer(method, path, cookie, {}, body);
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await send(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body as any;
};
const botOf = async (cookie: string, id: string) => ((await ok(cookie, "GET", "/api/bots")).bots as Record<string, unknown>[]).find((bot) => bot.id === id);

const activity = (id: string, name: string, args: unknown): RunMessage => ({ id, role: "bot", kind: "activity", tool: { name, ok: true, input: JSON.stringify(args) } });
const recorded = () => draftWorkflow([{ id: "ask", role: "user", kind: "text", text: "Anote o pedido" }, activity("a", "Write", { file_path: "a.txt", content: "um" }), activity("b", "Write", { file_path: "b.txt", content: "dois" })])!.workflow;
const skillText = (name: string) => `---\nname: ${name}\ndescription: Confere.\n---\nConfira duas vezes.\n`;

/** One more of what a call uses up, made by whoever sets that bot up. */
async function make(what: string, profile: Profile): Promise<Record<string, string>> {
  const by = profile === "personal-owner" ? who[profile] : root, bot = known[profile]!.bot!, n = ++count;
  if (what === "looseSkill") {
    await ok(by, "POST", `/api/bots/${bot}/skill-template`, { name: `solta-${n}`, description: "Confere.", source: "written", text: skillText(`solta-${n}`), enabled: true });
    return { looseSkill: `solta-${n}` };
  }
  if (what === "groupSkill") {
    await librarySkill(`setor-${n}`);
    await ok(root, "PATCH", `/api/skills-library/setor-${n}`, { groups: [known.owner.unit] });
    return { groupSkill: `setor-${n}` };
  }
  if (what === "topic" || what === "entry") {
    const path = `memory/assunto-${n}.md`;
    const { entry } = await ok(by, "PUT", `/api/bots/${bot}/memory/file`, { path, text: `Assunto ${n}.` });
    return what === "topic" ? { topic: encodeURIComponent(path) } : { entry: entry.id };
  }
  if (what === "ownEntry") {
    // A note of their own to take back; who may not write one is refused before any entry is looked for.
    const { body } = await send(who[profile], "PUT", `/api/bots/${bot}/memory/mine/file`, { path: `memory/meu-${n}.md`, text: `Meu ${n}.` });
    return { ownEntry: (body as { entry?: { id: string } }).entry?.id ?? "nenhuma" };
  }
  if (what === "command") return { command: `comando-${n}` };
  if (what === "spare") return { spare: (await ok(root, "POST", "/api/bots", { name: `Pedinte ${n}`, visibility: "everyone" })).bot.id };
  if (what === "workflow") {
    const { skill } = await ok(root, "POST", "/api/skill-burgers", { workflow: recorded(), name: `fluxo-${n}`, botId: known.owner.bot });
    return { workflow: skill.name, workflowSha: skill.sha256 };
  }
  throw new Error(`nothing makes ${what}`);
}
const librarySkill = async (name: string) => {
  await ok(root, "POST", "/api/skills-library", { text: skillText(name) });
  await ok(root, "PATCH", `/api/skills-library/${name}`, { enabled: true });
};

const fill = (value: unknown, bag: Record<string, string>): unknown => {
  if (value === "{accessNow}") return access;
  if (typeof value === "string") return value.replace(/\{(\w+)\}/gu, (_all, key: string) => { if (bag[key] === undefined) throw new Error(`no {${key}}`); return bag[key]; });
  if (Array.isArray(value)) return value.map((one) => fill(one, bag));
  return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, fill(one, bag)])) : value;
};

/** Whether the server let this person in; an answer that says neither yes nor no is a broken example, not a refusal. */
async function lets(profile: Profile, one: Call, broken: string[]): Promise<boolean> {
  const bag = known[profile]!;
  if (one.fields) {
    const bot = await botOf(who[profile], bag.bot!);
    return bot !== undefined && one.fields.every((name) => bot[name] !== undefined);
  }
  if (one.fresh && bag[one.fresh] === undefined) Object.assign(bag, await make(one.fresh, profile));
  const { status, body } = await send(who[profile], one.method, fill(one.path, bag) as string, fill(one.body, bag));
  if (one.list && status === 200) return ((body as Record<string, any>)[one.list.key] as { id?: string; botId?: string }[] | undefined ?? []).some((item) => [item.id, item.botId].includes(bag[one.list!.id.slice(1, -1)]));
  const allowed = status < 300 || (one.passes ?? []).includes(status);
  if (allowed && one.fresh) delete bag[one.fresh];
  if (!allowed && ![401, 403, 404, ...one.refuses ?? []].includes(status)) broken.push(`${profile} ${one.method} ${one.path}: ${status} ${JSON.stringify(body).slice(0, 160)}`);
  return allowed;
}

async function hold(more: readonly Permission[]): Promise<void> {
  const { profiles } = await ok(root, "GET", "/api/identity/profiles");
  for (const profile of PROFILES) {
    const own = profiles.find((one: { id: string }) => one.id === server.profileOf(who[profile]));
    await ok(root, "PATCH", `/api/identity/profiles/${own.id}`, { name: own.name, requiresCode: false, permissions: [...new Set([...BASE[profile] ?? [], ...more])], updatedAt: own.updatedAt });
  }
}

const asks = (row: ConfigRow, round: number) => ROUNDS[round]!.length === 0 || [row.needs, row.readNeeds].some((one) => one !== undefined && ROUNDS[round]!.includes(one));

/** What a list says of an automation to each person: its words, only that it is there, or nothing. */
const told: Record<"routine" | "webhook", Partial<Record<Profile, "full" | "summary">>> = { routine: {}, webhook: {} };
async function levels(): Promise<void> {
  for (const [kind, path, key] of [["routine", "/api/routines", "routines"], ["webhook", "/api/webhooks", "webhooks"]] as const) for (const profile of PROFILES) {
    const one = (await ok(who[profile], "GET", path))[key].find((item: { id: string }) => item.id === known[profile][kind]) as { prompt?: string } | undefined;
    if (one) told[kind][profile] = one.prompt ? "full" : "summary";
  }
}

beforeAll(async () => {
  server = await startIdentityServer({}, { features: { singleLine: true, skillsLibrary: true } });
  root = server.ownerCookie();
  folder = mkdtempSync(join(tmpdir(), "dmz-config-parity-"));
  mkdirSync(join(folder, "work"));
  for (const profile of PROFILES) who[profile] = server.cookieFor(BASE[profile] ?? []);
  await hold(EVERYDAY);
  const unit = (await ok(root, "POST", "/api/org/units", { name: "Compras" })).unit.id as string;
  const bot = (await ok(root, "POST", "/api/bots", { name: "Cotador", visibility: "everyone" })).bot.id as string;
  const listed = (await ok(root, "GET", "/api/team/people")).people as { key: string; email: string }[];
  const keys = {} as Record<Profile, string>, ids = {} as Record<Profile, string>;
  for (const profile of PROFILES) {
    const { person } = await ok(who[profile], "GET", "/api/identity/me");
    ids[profile] = person.id;
    keys[profile] = listed.find((one) => one.email === person.email)!.key;
  }
  await ok(root, "PUT", `/api/org/units/${unit}/people/${ids.responsible}`, { role: "responsible" });
  await ok(root, "PUT", `/api/bots/${bot}/unit`, { unitId: unit });
  await ok(root, "PUT", `/api/bots/${bot}/reports-to`, { person: keys.owner });
  Object.assign(access.people, { [keys.editor]: "edit", [keys.chatter]: "chat", [keys.viewer]: "view", [keys.connectors]: "view", [keys.operator]: "view" });
  await ok(root, "PUT", `/api/bots/${bot}/access`, access);
  await ok(root, "PUT", `/api/bots/${bot}/operators`, { operators: [`person:${keys.operator}`] });
  await ok(root, "POST", "/api/mcp/servers", { name: "estoque", command: process.execPath, args: ["--version"] });
  await ok(root, "PATCH", "/api/mcp/servers/estoque", { enabled: true });
  await ok(root, "PUT", "/api/resource-grants/mcp/estoque", { scope: "all" });
  await librarySkill("da-casa");

  const personal = ((await ok(who["personal-owner"], "GET", "/api/bots")).bots as { id: string; defaultBot?: object }[]).find((one) => one.defaultBot)!.id;
  const spare = (await ok(root, "POST", "/api/bots", { name: "Vizinho" })).bot.id;
  const sales = (await ok(root, "POST", "/api/org/units", { name: "Vendas" })).unit.id as string;
  await ok(root, "POST", "/api/agent-links", { toBot: bot, from: { kind: "bot", id: spare } });
  await ok(root, "POST", "/api/agent-links", { fromGroup: sales, toGroup: unit });
  const { links } = await ok(root, "GET", "/api/agent-links") as { links: { id: string; to: { botId?: string; groupId?: string } }[] };
  const link = links.find((one) => one.to.botId === bot)!.id, groupLink = links.find((one) => one.to.groupId === unit)!.id;
  const shared = { unit, link, groupLink, mcp: "estoque", profile: (await ok(root, "GET", "/api/capability-profiles")).profiles[0].id as string, librarySkill: "da-casa", folder: join(folder, "work"), operatorKey: `person:${keys.operator}` };
  for (const profile of PROFILES) known[profile] = { ...shared, key: keys[profile], bot: profile === "personal-owner" ? personal : bot };

  await ok(who["personal-owner"], "PATCH", `/api/bots/${personal}`, { sidebarHidden: true });
  for (const [by, id] of [[root, bot], [who["personal-owner"], personal]] as const) {
    await ok(by, "POST", `/api/bots/${id}/skill-template`, { name: "conferencia", description: "Confere.", source: "written", text: skillText("conferencia"), enabled: true });
    // With its API on, the bot is a way in from outside.
    await ok(by, "POST", `/api/bots/${id}/bot-api`, { enabled: true });
    await ok(by, "PUT", `/api/bots/${id}/memory/file`, { path: "MEMORY.md", text: "Prazo: cinco dias." });
    for (const patch of [
      { title: "Compras" }, { description: "Cota precos" }, { soul: "Compare tres fornecedores." }, { replyStyle: "conversational" }, { color: "blue" }, { memoryEnabled: true }, { memoryUpkeep: true }, { memoryLearnAboutMe: true },
      { autoStartVps: false }, { cwd: join(folder, "work") }, { composio: true }, { connectorScopes: { apps: { gmail: "read" } } }, { connectorTools: { gmail: { tools: "*" } } }, { mcpServers: ["estoque"] }, { xResearch: false },
      { toolScope: { deny: ["mcp:mail:send"] } }, { browser: true }, { teamFilesEdit: true }, { alwaysAllow: ["Bash"] }, { fallback: [{ instanceId: "claude", model: "claude-sonnet-5-5" }] }, { checkWork: {} }, { lightPeerTurns: true }, { cacheKeepWarm: true }, { parkDirectMessages: true },
      { speakReplies: true }, { liveOverride: { provider: "openai" } }, { liveVoice: "marin" }, { notifications: true }, { approvalMode: "ask" },
    ]) {
      // Who manages the bot sets what a person may not set on their own; on a person's own bot nobody does.
      const { status } = await send(by, "PATCH", `/api/bots/${id}`, patch);
      if (id === bot) expect(status, JSON.stringify(patch)).toBe(200);
    }
  }
  for (const profile of PROFILES) {
    const bag = known[profile], made = await send(who[profile], "POST", `/api/bots/${bag.bot}/tasks`, { title: `Conversa de ${profile}` });
    bag.skill = "conferencia";
    if (made.status < 300) bag.thread = (made.body as any).task.threadId;
  }
  const schedule = { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 };
  // Their authors are not the bot's owner, so being one and being the other are told apart.
  const routine = async (profile: Profile) => {
    const { id } = (await ok(who[profile], "POST", "/api/routines", { name: "Conferir prazos", prompt: "Confira os prazos.", botId: known[profile].bot, schedule })).routine as { id: string };
    const { run } = await ok(who[profile], "POST", `/api/routines/${id}/run`);
    return { routine: id, run: run.id as string };
  };
  const webhook = async (profile: Profile) => ({ webhook: (await ok(who[profile], "POST", "/api/webhooks", { name: "Pedidos", prompt: "Leia o pedido.", botId: known[profile].bot })).webhook.id as string });
  const authored = { ...await routine("chatter"), ...await webhook("editor") };
  for (const profile of PROFILES) Object.assign(known[profile], profile === "personal-owner" ? { ...await routine(profile), ...await webhook(profile) } : authored);
  for (const profile of PROFILES) known[profile] = { ...known.owner, ...known[profile] };
  await levels();

  for (const [round, more] of ROUNDS.entries()) {
    await hold(more);
    const rows = CONFIG_MATRIX.filter((row) => asks(row, round));
    for (const row of rows) said[round]!.set(row.id, { sees: new Set(), changes: new Set(), broken: [] });
    // Everything is read before anything is changed, so no answer depends on what another profile wrote.
    for (const row of rows) for (const profile of PROFILES) {
      const heard = said[round]!.get(row.id)!;
      if (row.read && await lets(profile, row.read, heard.broken)) heard.sees.add(profile);
    }
    for (const row of rows) for (const profile of PROFILES) {
      const heard = said[round]!.get(row.id)!, answers: boolean[] = [];
      for (const one of row.write ?? []) answers.push(await lets(profile, one, heard.broken));
      if (answers.length > 0 && answers.every(Boolean)) heard.changes.add(profile);
      else if (answers.some(Boolean)) heard.broken.push(`${profile}: some of the calls of ${row.id} let them in and some don't`);
    }
  }
}, 900_000);
afterAll(async () => { await server?.stop(); if (folder) await removeTempDir(folder); });

const holds = (profile: Profile, needed: Permission | undefined, round: number) => needed === undefined || ROUNDS[round]!.includes(needed) || (BASE[profile] ?? []).includes(needed);

describe("a bot's configuration beside its routes", () => {
  it.each(CONFIG_MATRIX.map((row) => [row.id, row] as const))("%s", (_id, row) => {
    const problems: string[] = [];
    for (const [round, more] of ROUNDS.entries()) {
      const heard = said[round]!.get(row.id);
      if (!heard) continue;
      const at = more.length ? `with ${more.join(", ")}` : "with nothing more";
      problems.push(...heard.broken);
      for (const [side, calls, needed] of [["sees", row.read, row.readNeeds], ["changes", row.write, row.needs]] as const) {
        const cell = row[side];
        if (cell === null) { problems.push(`${row.title}: "${side}" is still open; the routes let in ${[...heard[side]].join(", ") || "nobody"}`); continue; }
        if (!calls) continue;
        const expected = PROFILES.filter((profile) => cell.includes(profile) && holds(profile, needed, round));
        const answered = PROFILES.filter((profile) => heard[side].has(profile));
        if (expected.join() !== answered.join()) problems.push(`${side}, ${at}: the matrix says ${expected.join(", ") || "nobody"}; the routes let in ${answered.join(", ") || "nobody"}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("keeps the accounts a bot is limited to in its other apps when one app is switched in its settings", async () => {
    const { bot } = await ok(root, "POST", "/api/bots", { name: "Duas contas", visibility: "everyone" });
    const sent = async () => (await ok(root, "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === bot.id);
    const flip = async (slug: string, on: boolean) => { await ok(root, "PATCH", `/api/bots/${bot.id}`, appSwitchPatch(await sent(), ["gmail", "slack", "email"], slug, on)); return (await sent()).connectorScopes; };
    await ok(root, "PATCH", `/api/bots/${bot.id}`, { connectorScopes: { apps: { gmail: "write", slack: "read" }, accounts: { gmail: ["ca_vendas"], slack: ["ca_loja"] } } });
    expect(await flip("email", true)).toEqual({ apps: { gmail: "write", slack: "read", email: "read" }, accounts: { gmail: ["ca_vendas"], slack: ["ca_loja"] } });
    const left = await flip("slack", false);
    expect(left).toMatchObject({ apps: { gmail: "write", email: "read" }, accounts: { gmail: ["ca_vendas"] } });
    expect(connectorAccessDecision(left, [{ slug: "GMAIL_SEND_EMAIL", account: "ca_diretoria" }])).toMatchObject({ ok: false, reason: "account" });
    // Left out from the Studio too.
    await ok(root, "POST", "/api/studio/apply", { operations: [{ op: "set_bot_app", bot: bot.id, app: "email", blocked: true }] });
    expect((await sent()).connectorScopes).toMatchObject({ apps: { gmail: "write" }, accounts: { gmail: ["ca_vendas"] } });
  }, 60_000);

  it("gives an app switched back on the level and accounts it had, whoever switched it off, and a new one only reading", async () => {
    const connected = ["gmail", "slack", "github", "email"];
    const { bot } = await ok(root, "POST", "/api/bots", { name: "Liga e desliga", visibility: "everyone" });
    const sent = async () => (await ok(root, "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === bot.id);
    const set = (patch: unknown) => ok(root, "PATCH", `/api/bots/${bot.id}`, patch);
    const flip = async (slug: string, on: boolean, accounts?: string[]) => { await set(appSwitchPatch(await sent(), connected, slug, on, accounts)); return (await sent()).connectorScopes; };
    const asBefore = { apps: { gmail: "read", slack: "write" }, accounts: { gmail: ["ca_1"] } };
    await set({ connectorScopes: asBefore });
    expect((await flip("gmail", false)).apps).toEqual({ slack: "write" });
    expect(await flip("gmail", true)).toEqual(asBefore);
    // Switched off by a list that says nothing of it, as the Advanced settings send.
    await set({ connectorScopes: { apps: { slack: "write" } } });
    expect(await flip("gmail", true)).toEqual(asBefore);
    // Left out in the Studio, switched on in the window.
    await ok(root, "POST", "/api/studio/apply", { operations: [{ op: "set_bot_app", bot: bot.id, app: "email", blocked: true }] });
    expect(await flip("github", true, ["ca_9"])).toMatchObject({ apps: { github: "read" }, accounts: { gmail: ["ca_1"], github: ["ca_9"] } });
    // What was before is the server's to say, not the request's.
    await set({ connectorScopes: { apps: {}, off: { discord: { level: "write" }, gmail: { level: "write" } } } });
    expect((await send(root, "PATCH", `/api/bots/${bot.id}`, appSwitchPatch(await sent(), connected, "discord", true))).body, "nor does it stand for the accounts").toMatchObject({ errorKey: "serverError.bot.pickAccounts" });
    expect(await flip("discord", true, ["ca_7"])).toMatchObject({ apps: { discord: "read" }, accounts: { discord: ["ca_7"] } });
    expect(await flip("gmail", true)).toMatchObject({ apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] } });
    // A bot nobody limited had everything.
    await set({ connectorScopes: null });
    await flip("slack", false);
    expect((await flip("slack", true)).apps.slack).toBe("write");
  }, 60_000);

  it("lets the same people leave an app or a skill out from the Studio as by the bot's own routes", async () => {
    await hold([]);
    const cell = (id: string) => CONFIG_MATRIX.find((row) => row.id === id)!.changes!;
    const lets = {} as Record<string, Profile[]>;
    const { groupSkill } = await make("groupSkill", "owner");
    for (const [name, operation] of [["app", { op: "set_bot_app", app: "email" }], ["own", { op: "set_bot_skill", skill: "conferencia" }], ["group", { op: "set_bot_skill", skill: groupSkill }]] as const) for (const blocked of [true, false]) {
      const said = lets[`${name} ${blocked}`] = [] as Profile[];
      for (const profile of PROFILES) {
        const { status, body } = await send(who[profile], "POST", "/api/studio/preview", { operations: [{ ...operation, bot: known[profile].bot, blocked }] });
        if (status === 200) said.push(profile);
        else expect([403, 404], `${profile} ${name}: ${JSON.stringify(body)}`).toContain(status);
      }
    }
    const app = [...cell("access.app-level")], own = [...cell("skills.switch")], group = [...cell("skills.group-out")];
    const inOrder = (cells: readonly Profile[]) => PROFILES.filter((profile) => cells.includes(profile));
    expect(lets).toEqual({ "app true": inOrder(app), "app false": inOrder(app), "own true": inOrder(own), "own false": inOrder(own), "group true": inOrder(group), "group false": inOrder(group) });
  }, 60_000);

  it("tells who manages the bot in the Studio's reading, the same people its route lets change what only they may", async () => {
    const managing = CONFIG_MATRIX.find((row) => row.id === "access.folder")!.changes!, told: Profile[] = [], drawn: Profile[] = [];
    for (const profile of PROFILES) {
      const { nodes } = await ok(who[profile], "GET", "/api/studio") as { nodes: { id: string; can: { op: string; allowed: boolean }[] }[] };
      const can = nodes.find((node) => node.id === `bot:${known[profile].bot}`)?.can.find((one) => one.op === "manage_bot");
      if (can) drawn.push(profile);
      if (can?.allowed) told.push(profile);
    }
    expect(drawn).toEqual([...PROFILES]);
    expect(told.toSorted()).toEqual([...managing].toSorted());
  }, 60_000);

  it("refuses the bot's owner who does not manage it a way to send without asking, and lets who manages it", async () => {
    await hold([]);
    const answers = {} as Record<string, number>, kept = async (profile: Profile) => (await ok(who[profile], "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === known[profile].bot).outbound;
    await ok(root, "PATCH", `/api/bots/${known.owner.bot}`, { outbound: { policy: "ask" } });
    for (const profile of ["owner", "personal-owner", "editor", "responsible", "manager"] as const) {
      const before = await kept(profile);
      answers[profile] = (await send(who[profile], "PATCH", `/api/bots/${known[profile].bot}`, { outbound: { policy: "allow" } })).status;
      expect(await kept(profile), profile).toEqual(answers[profile] === 403 ? before : { policy: "allow" });
    }
    // Who only sees the bot is told which it is.
    expect(await kept("viewer")).toEqual({ policy: "allow" });
    expect(answers).toEqual({ owner: 403, "personal-owner": 403, editor: 403, responsible: 200, manager: 200 });
  }, 60_000);

  it("tells an automation's words to its author alone, and to who manages the bot only that it is there", () => {
    expect(told).toEqual({
      routine: { chatter: "full", manager: "summary", responsible: "summary", "personal-owner": "full" },
      webhook: { editor: "full", manager: "summary", responsible: "summary", "personal-owner": "full" },
    });
  });

  it("lets who chats with the bot save a workflow and take back their own, and nobody who only sees it", async () => {
    const { workflow, workflowSha } = await make("workflow", "owner");
    const saved = (await ok(root, "GET", "/api/skill-burgers")).skills.find((one: { name: string }) => one.name === workflow);
    expect(saved.canChange).toBe(true);
    await ok(root, "DELETE", `/api/skill-burgers/${workflow}?sha256=${workflowSha}`);
    const body = { workflow: recorded(), name: "fluxo-da-conversa", botId: known.owner.bot };
    expect((await send(who.viewer, "POST", "/api/skill-burgers", body)).status).toBe(403);
    const { skill } = await ok(who.chatter, "POST", "/api/skill-burgers", body);
    expect((await send(who.editor, "DELETE", `/api/skill-burgers/${skill.name}?sha256=${skill.sha256}`)).status).toBe(403);
    await ok(who.chatter, "DELETE", `/api/skill-burgers/${skill.name}?sha256=${skill.sha256}`);
  });
});

describe("the bot's lines of work of a room and of an item", () => {
  const seen = async (profile: Profile) => ((await ok(who[profile], "GET", `/api/bots/${known.owner.bot}/lines`)).lines as { id: string; origin: string }[]);
  let open: string, closed: string, item: string;

  beforeAll(async () => {
    const bot = known.owner.bot!;
    const hidden = (await ok(root, "POST", "/api/bots", { name: "Reservado" })).bot.id as string;
    await ok(root, "PUT", `/api/bots/${hidden}/reports-to`, { person: known.owner.key });
    await ok(root, "PUT", `/api/bots/${hidden}/unit`, { unitId: known.owner.unit });
    await ok(root, "PUT", `/api/bots/${hidden}/access`, access);
    await hold(["rooms.create"]);
    for (const [name, memberIds] of [["Sala aberta", [bot]], ["Sala reservada", [bot, hidden]]] as const) await ok(who.owner, "POST", "/api/groups", { name, memberIds });
    // A room is made of bots the same people see; one of them is then kept to its owner.
    await ok(root, "PUT", `/api/bots/${hidden}/unit`, { unitId: null });
    await ok(root, "PUT", `/api/bots/${hidden}/access`, { everyone: "none", people: {} });
    const thread = (await ok(who.chatter, "POST", `/api/bots/${bot}/tasks`, { title: "Pedido 12" })).task.threadId as string;
    await server.restart((dataDir) => {
      const lines = openWorkLines(dataDir);
      lines.forgetThread(thread);
      item = lines.startSession({ bot, origin: "item", source: "ch", ref: null, label: "Pedido 12" }, thread).id;
      lines.close();
      const file = join(dataDir, "bots.json"), saved = JSON.parse(readFileSync(file, "utf8"));
      const own = (Array.isArray(saved) ? saved : saved.bots).find((one: { id: string }) => one.id === bot);
      own.tasks.find((task: { threadId: string }) => task.threadId === thread).openedBy = { kind: "channel", botId: bot, name: "Cotador", at: 1 };
      writeFileSync(file, JSON.stringify(saved));
    });
    const rooms = (await seen("operator")).filter((line) => line.origin === "room") as { id: string; name?: string; label?: string }[];
    expect(rooms).toHaveLength(2);
    const named = (text: string) => rooms.find((line) => JSON.stringify(line).includes(text))!.id;
    [open, closed] = [named("Sala aberta"), named("Sala reservada")];
  }, 300_000);

  it("are told as the room is, an item only to who chats with the bot, and all of them to its operator", async () => {
    const lists = {} as Record<string, string[]>;
    for (const profile of PROFILES.filter((one) => one !== "personal-owner")) {
      const lines = new Set((await seen(profile)).map((line) => line.id));
      lists[profile] = Object.entries({ open, closed, item }).filter(([, id]) => lines.has(id)).map(([name]) => name);
    }
    const reader = ["open", "item"];
    expect(lists).toEqual({ owner: ["open", "closed", "item"], manager: [], responsible: reader, editor: reader, chatter: reader, viewer: ["open"], connectors: ["open"], operator: ["open", "closed", "item"] });
    expect((await send(who.viewer, "GET", `/api/bots/${known.owner.bot}/lines/${closed}`)).status).toBe(404);
    expect((await send(who.viewer, "GET", `/api/bots/${known.owner.bot}/lines/${item}`)).status).toBe(404);
    expect((await send(who.chatter, "GET", `/api/bots/${known.owner.bot}/lines/${item}`)).status).toBe(200);
    expect((await send(who["personal-owner"], "GET", `/api/bots/${known.owner.bot}/lines`)).status).toBe(404);
  }, 60_000);
});
