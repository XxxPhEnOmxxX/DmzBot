// What a bot is set up with (its instructions, folder, standing permissions and choices of tools) reaches who edits or
// manages it, and nobody else by any way out: lists, one bot, its conversations, the live stream, or any other reading.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";
import { ROUTE_PERMISSIONS } from "./route-permissions.ts";

type Seen = Record<string, any>;
const CONFIGURES = ["owner", "manager", "responsible", "editor"] as const, ONLY_USES = ["chatter", "viewer", "connectors"] as const;
type Who = (typeof CONFIGURES)[number] | (typeof ONLY_USES)[number];
/** What each field is given; `soulHash` comes with the instructions. */
const SET = { soul: "MARCA-INSTRUCOES nunca passe de cem mil.", alwaysAllow: ["Bash:MARCA-COMANDO"], mcpServers: ["marca-estoque"],
  connectorTools: { gmail: { tools: ["GMAIL_MARCA"] } }, connectorScopes: { apps: { gmail: "read" } }, toolScope: { deny: ["mcp:marca-escopo:send"] }, toolsOff: ["images"] };
const FIELDS = [...Object.keys(SET), "soulHash", "cwd", "capabilityProfile", "toolsOn"];
const MARKS = ["MARCA-INSTRUCOES", "MARCA-COMANDO", "GMAIL_MARCA", "marca-escopo", "marca-pasta"];

let server: IdentityServer, folder: string, bot: string, room: { id: string; threadId: string };
const who = {} as Record<Who, string>, keys = {} as Record<Who, string>;
const people: Record<string, string> = {};

const send = (cookie: string, method: string, path: string, body?: unknown) => server.answer(method, path, cookie, {}, body);
const ok = async (cookie: string, method: string, path: string, body?: unknown): Promise<Seen> => {
  const { status, body: answer } = await send(cookie, method, path, body);
  expect(status, `${method} ${path} ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
};
const listed = async (one: Who): Promise<Seen> => ((await ok(who[one], "GET", "/api/bots")).bots as Seen[]).find(({ id }) => id === bot)!;
const share = () => ok(who.owner, "PUT", `/api/bots/${bot}/access`, { everyone: "none", people });
const withheld = (seen: Seen, where: string) => {
  for (const name of FIELDS) expect(seen, `${where}: ${name}`).not.toHaveProperty(name);
  for (const mark of MARKS) expect(JSON.stringify(seen), where).not.toContain(mark);
};
const whole = (seen: Seen, where: string) => { for (const name of FIELDS) expect(seen, `${where}: ${name}`).toHaveProperty(name); };
const frameOf = (stream: EventStreamReader, title: string) => stream.waitFor(({ event, data }) => event === "bot" && (data.bot as Seen).id === bot && (data.bot as Seen).title === title).then(({ data }) => data.bot as Seen);

beforeAll(async () => {
  server = await startIdentityServer({});
  folder = mkdtempSync(join(tmpdir(), "marca-pasta-"));
  mkdirSync(join(folder, "work"));
  who.owner = server.ownerCookie();
  who.manager = server.cookieFor(["bots.manage", "bots.trust"]);
  who.connectors = server.cookieFor(["connectors.manage"]);
  for (const one of ["responsible", "editor", "chatter", "viewer"] as const) who[one] = server.cookieFor([]);
  const team = (await ok(who.owner, "GET", "/api/team/people")).people as { key: string; email: string }[];
  const ids = {} as Record<Who, string>;
  for (const one of Object.keys(who) as Who[]) {
    const { person } = await ok(who[one], "GET", "/api/identity/me");
    ids[one] = person.id;
    keys[one] = team.find(({ email }) => email === person.email)!.key;
  }
  const unit = (await ok(who.owner, "POST", "/api/org/units", { name: "Compras" })).unit.id as string;
  await ok(who.owner, "PUT", `/api/org/units/${unit}/people/${ids.responsible}`, { role: "responsible" });
  bot = (await ok(who.owner, "POST", "/api/bots", { name: "Cotador", visibility: "everyone" })).bot.id;
  await ok(who.owner, "PUT", `/api/bots/${bot}/unit`, { unitId: unit });
  Object.assign(people, { [keys.editor]: "edit", [keys.chatter]: "chat", [keys.viewer]: "view", [keys.connectors]: "view" });
  await ok(who.owner, "POST", "/api/mcp/servers", { name: "marca-estoque", command: process.execPath, args: ["--version"] });
  const { profiles } = await ok(who.owner, "GET", "/api/capability-profiles") as { profiles: { id: string }[] };
  await ok(who.owner, "PATCH", `/api/bots/${bot}`, { ...SET, cwd: join(folder, "work"), capabilityProfile: profiles[0]!.id, toolsOn: ["data"], title: "Compras" });
  // Everyone sees the bot while the room is made, so each of them reads it; the bot is narrowed after.
  room = (await ok(who.owner, "POST", "/api/groups", { name: "Cotações", memberIds: [bot] })).group;
  await share();
}, 120_000);
afterAll(async () => { await server?.stop(); if (folder) rmSync(folder, { recursive: true, force: true }); });

describe("what a bot is set up with", () => {
  it.each(CONFIGURES)("reaches %s whole, in the list and alone", async (one) => {
    whole(await listed(one), "list");
    whole((await ok(who[one], "GET", `/api/bots/${bot}`)).bot, "one bot");
  });

  it.each(ONLY_USES)("does not reach %s, who still gets what the chat needs", async (one) => {
    const seen = await listed(one);
    withheld(seen, "list");
    withheld((await ok(who[one], "GET", `/api/bots/${bot}`)).bot, "one bot");
    expect(seen).toMatchObject({ name: "Cotador", title: "Compras", description: expect.any(String), modelSelection: expect.any(Object), approvalMode: expect.any(String), color: expect.any(String) });
  });

  it("does not come with a conversation of who only chats, nor with the change they may make", async () => {
    const made = await ok(who.chatter, "POST", `/api/bots/${bot}/tasks`, {});
    withheld(made.bot, "new conversation");
    const seen = await listed("chatter");
    expect(seen.tasks.length).toBeGreaterThan(0);
    for (const task of seen.tasks) {
      expect(task).not.toHaveProperty("alwaysAllow");
      withheld((await ok(who.chatter, "POST", `/api/bots/${bot}/tasks/${task.threadId}?messages=20`, {})).bot, "an opened conversation");
    }
    withheld((await ok(who.chatter, "PATCH", `/api/bots/${bot}`, { color: "teal" })).bot, "answer to a change");
  });

  it("does not come live when the owner changes it, and does to who edits", async () => {
    const chatter = server.stream(who.chatter), viewer = server.stream(who.viewer), editor = server.stream(who.editor), thread = server.stream(who.chatter, "?frames=thread");
    const all = [chatter, viewer, editor, thread];
    try {
      await Promise.all(all.map((one) => one.waitFor(({ event }) => event === "hello")));
      await ok(who.owner, "PATCH", `/api/bots/${bot}`, { title: "Cotações", soul: `${SET.soul} E peça três preços.` });
      whole(await frameOf(editor, "Cotações"), "editor's frame");
      for (const one of [chatter, viewer, thread]) {
        withheld(await frameOf(one, "Cotações"), "frame");
        for (const mark of MARKS) expect(JSON.stringify(one.events)).not.toContain(mark);
      }
    } finally { for (const one of all) one.close(); }
  });

  it("comes and goes with the right to edit, on the frame that says so", async () => {
    const stream = server.stream(who.chatter);
    const next = (level: string, from: number) => stream.waitFor((event) => stream.events.indexOf(event) >= from && event.event === "bot" && (event.data.bot as Seen).id === bot && (event.data.bot as Seen).yourAccess === level).then(({ data }) => data.bot as Seen);
    try {
      await stream.waitFor(({ event }) => event === "hello");
      let from = stream.events.length;
      people[keys.chatter] = "edit";
      await share();
      whole(await next("edit", from), "given");
      from = stream.events.length;
      people[keys.chatter] = "chat";
      await share();
      withheld(await next("chat", from), "taken");
    } finally {
      stream.close();
      people[keys.chatter] = "chat";
      await share();
    }
  });

  it("is in nothing else they can read", async () => {
    const thread = (await listed("chatter")).tasks[0].threadId as string;
    const paths = [...new Set(ROUTE_PERMISSIONS.filter(({ methods, path }) => (methods as readonly string[]).some((method) => method === "GET" || method === "*") && !path.startsWith("/api/events") && !path.includes("stream"))
      .flatMap(({ path }) => {
        const filled = path.replace(/\/\*$/u, "").replace(/^(\/api\/groups)\/:\w+/u, `$1/${room.id}`).replace(/^(\/api\/threads)\/:\w+/u, `$1/${thread}`).replace(/^(\/api\/bots)\/:\w+/u, `$1/${bot}`).replace(/:thread\w*/gu, thread).replace(/:\w+/gu, bot);
        return filled.endsWith("/search") ? [`${filled}?q=MARCA`] : [filled];
      }))];
    expect(paths.length).toBeGreaterThan(50);
    let read = 0;
    for (const one of ONLY_USES) for (const path of paths) {
      const { status, body } = await send(who[one], "GET", path);
      if (status >= 300) continue;
      read += 1;
      for (const mark of MARKS) expect(JSON.stringify(body), `${one} ${path}`).not.toContain(mark);
    }
    expect(read).toBeGreaterThan(50);
  }, 120_000);
});
