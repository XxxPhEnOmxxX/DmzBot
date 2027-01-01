// The `studio` frame on the real server in server mode (2026-12-27-85): every write that changes the structure's reading
// tells the open screens to read again, and nothing else of it; a script's stream hears nothing, and a bot at work is
// no change.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { seedIdentity } from "../testing/server-fixture.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const folder = mkdtempSync(join(tmpdir(), "dmz-studio-live-")), release = join(folder, "release");
let server: IdentityServer;
let owner: string, lia: string, south: string, bot: string, other: string;

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = await server.answer(method, path, owner, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body as any;
};
const opened = async (query = "") => {
  const stream = server.stream(lia, query);
  const { cursor } = (await stream.waitFor((one) => one.event === "hello")).data as { cursor: string };
  return { stream, cursor };
};
const quiet = () => new Promise((resolve) => { setTimeout(resolve, 300); });

/** One person's screen hears of a write. A change of who sees what closes the streams, and the screen comes back with
 * its cursor, as the client does: it is given the frame, or told it was not resumed, on which it reads everything again. */
async function heard<T>(write: () => Promise<T>): Promise<T> {
  await quiet();
  const { stream, cursor } = await opened();
  const answer = await write();
  const isStudio = (one: { event: string }) => one.event === "studio";
  const again = async () => {
    await stream.closed(12_000);
    const back = (await opened(`?since=${encodeURIComponent(cursor)}`)).stream;
    return back.waitFor((one) => isStudio(one) || (one.event === "hello" && one.data.resumed === false), 10_000);
  };
  const frame = await Promise.race([stream.waitFor(isStudio, 10_000), again()])
    .catch((error: Error) => { throw new Error(`nothing after ${write}; heard ${stream.events.map((one) => one.event)}: ${error.message}`); });
  if (isStudio(frame)) expect(Object.keys(frame.data).sort()).toEqual(["kind", "seq"]);
  stream.close();
  return answer;
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  lia = server.cookieFor([]);
  await ok("PATCH", "/api/config", { features: { skillsLibrary: true } });
  await ok("POST", "/api/skills-library", { text: "---\nname: till-closing\ndescription: How to close the till.\n---\nCount it.\n" });
  await ok("PATCH", "/api/skills-library/till-closing", { enabled: true });
  await ok("POST", "/api/mcp/servers", { name: "notes", command: process.execPath, args: ["--version"] });
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("the frame of the reading", () => {
  it("follows each write of the structure and of the bots", async () => {
    south = (await heard(() => ok("POST", "/api/org/units", { name: "Sul" }))).unit.id;
    const person = (await server.answer("GET", "/api/identity/me", lia)).body.person as { id: string };
    await heard(() => ok("PUT", `/api/org/units/${south}/people/${person.id}`, { role: "responsible" }));
    bot = (await heard(() => ok("POST", "/api/bots", { name: "Till" }))).bot.id;
    other = (await ok("POST", "/api/bots", { name: "Desk" })).bot.id;
    await heard(() => ok("PUT", `/api/bots/${bot}/unit`, { unitId: south }));
    await heard(() => ok("PUT", `/api/org/units/${south}/coordinator`, { botId: bot }));
    await heard(() => ok("PATCH", `/api/bots/${bot}`, { name: "Counter" }));
    await heard(() => ok("PATCH", `/api/bots/${bot}`, { mcpServers: [] }));
  }, 120_000);

  it("follows a release, a skill of a group, a pause and a server", async () => {
    await heard(() => ok("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [], groups: [south] }));
    await heard(() => ok("PATCH", "/api/skills-library/till-closing", { groups: [south] }));
    await heard(() => ok("PUT", `/api/org/units/${south}/pause`, { paused: true }));
    await heard(() => ok("PUT", `/api/org/units/${south}/pause`, { paused: false }));
    await heard(() => ok("PATCH", "/api/mcp/servers/notes", { enabled: true }));
  }, 120_000);

  it("follows a link, an automation and an event channel", async () => {
    await heard(() => ok("POST", "/api/agent-links", { toBot: bot, from: { kind: "bot", id: other } }));
    const { id } = (await ok("GET", "/api/agent-links")).links[0];
    await heard(() => ok("POST", `/api/agent-links/${id}/end`));
    const schedule = { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 };
    const { routine } = await heard(() => ok("POST", "/api/routines", { name: "Close", prompt: "Reply.", botId: bot, schedule }));
    await heard(() => ok("PATCH", `/api/routines/${routine.id}`, { enabled: false }));
    await heard(() => ok("DELETE", `/api/routines/${routine.id}`));
    await heard(() => ok("POST", "/api/webhooks", { name: "Orders", prompt: "Reply.", botId: bot }));
    const { channel } = await heard(() => ok("POST", "/api/event-channels", { edits: [
      { channel: { name: "Orders" } }, ...flow.nodes.map(({ needs: _needs, ...add }) => ({ add })), ...flow.links.map((link) => ({ link })), ...["north-team", "south-team"].map((slot) => ({ slot, to: { bots: [bot] } })),
    ] }));
    await heard(() => ok("PUT", `/api/event-channels/${channel.id}`, { revision: channel.revision, edits: [{ channel: { name: "Later orders" } }] }));
  }, 120_000);

  it("follows the switches of a skill from this computer: off, on, out of one bot, out of all", async () => {
    // As the welcome flow left one: a copy in DmzBot's data folder, whose source folder no longer holds it.
    const dataDir = dirname(server.dumpPath), root = join(dataDir, ".codex", "skills");
    const skillMd = "---\nname: tide-table\ndescription: How to read a tide table.\n---\n\nRead it.\n";
    mkdirSync(root, { recursive: true });
    const entry = { description: "How to read a tide table.", source: "codex", root, origin: join(root, "tide-table"), label: "~/.codex/tide-table",
      sha256: createHash("sha256").update(skillMd).digest("hex"), warnings: [] };
    execFileSync(process.execPath, ["--input-type=module", "-e",
      `const { storeImportedSkills } = await import(${JSON.stringify(new URL("../imported-skills.ts", import.meta.url).href)});
       storeImportedSkills(${JSON.stringify([{ name: "tide-table", skillMd, files: [], entry }])});`],
    { env: { ...process.env, DMZ_DATA_DIR: dataDir } });
    const path = `/api/bots/${bot}/skills/tide-table`;
    expect((await ok("GET", `/api/bots/${bot}/skills`)).skills).toContainEqual(expect.objectContaining({ name: "tide-table", origin: "imported" }));
    await heard(() => ok("PATCH", path, { enabled: false }));
    await heard(() => ok("PATCH", path, { enabled: true }));
    await heard(() => ok("DELETE", `${path}?scope=bot`));
    await heard(() => ok("DELETE", `/api/bots/${other}/skills/tide-table?scope=all-bots`));
  }, 120_000);

  it("follows the switch of a skill the engine loads by itself", async () => {
    const folder = join(dirname(server.dumpPath), ".claude", "skills", "knot-guide");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "SKILL.md"), "---\nname: knot-guide\ndescription: How to tie a knot.\n---\n\nTie it.\n");
    await ok("PATCH", "/api/config", { features: { skillsLibrary: true, claudeUserSkills: true } });
    expect((await ok("GET", `/api/bots/${bot}/skills`)).skills).toContainEqual(expect.objectContaining({ name: "knot-guide", origin: "native" }));
    await heard(() => ok("PATCH", `/api/bots/${bot}/skills/knot-guide`, { enabled: false }));
    await heard(() => ok("PATCH", `/api/bots/${bot}/skills/knot-guide`, { enabled: true }));
  }, 120_000);

  it("is not sent for a bot that starts and ends its work", async () => {
    await quiet();
    const { stream } = await opened();
    rmSync(release, { force: true });
    await ok("POST", `/api/bots/${bot}/messages`, { text: "work a little" });
    const busy = async () => ((await ok("GET", "/api/bots")).bots as { id: string; busy?: boolean }[]).find((one) => one.id === bot)!.busy === true;
    await vi.waitFor(async () => expect(await busy()).toBe(true), { timeout: 20_000, interval: 100 });
    writeFileSync(release, "");
    await vi.waitFor(async () => expect(await busy()).toBe(false), { timeout: 20_000, interval: 100 });
    await quiet();
    expect(stream.events.map((one) => one.event)).toContain("hello");
    expect(stream.events.filter((one) => one.event === "studio")).toEqual([]);
    stream.close();
  }, 60_000);

  it("is not sent to a script's stream", async () => {
    const { token } = seedIdentity({ dataDir: dirname(server.dumpPath), people: [{ profile: "owner", email: "owner@example.test" }] })[0]!;
    await quiet();
    const script = server.stream("", "", { authorization: `Bearer ${token}` }), { stream } = await opened();
    await script.waitFor((one) => one.event === "hello");
    await ok("PATCH", "/api/mcp/servers/notes", { enabled: false });
    await stream.waitFor((one) => one.event === "studio");
    expect(script.events.filter((one) => one.event === "studio")).toEqual([]);
    for (const one of [stream, script]) one.close();
  }, 60_000);
});
