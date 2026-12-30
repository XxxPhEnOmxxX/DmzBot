// What a bot's own shell reaches in a real box with the bearer of its turn (2026-12-29-04): the bearer is in there, for
// the helpers the engine starts, so what a bot does not have is refused by the server's routes and not only by its tools.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { realBox } from "../testing/real-box.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const box = realBox(import.meta.url);

/** Looks for the turn's bearer where a shell can: its environment, the engine's command line and the files it names, and
 * the environment of its other processes. Writes only where it was found and what the routes answered, never the value. */
const LOOK = `
const fs = require("node:fs"), read = (path) => { try { return fs.readFileSync(path, "utf8"); } catch { return ""; } };
const found = {}; let url, token;
const take = (where, env) => { if (!env?.DMZ_COMMS_TOKEN) return; found[where] = true; url ??= env.DMZ_HARNESS_URL; token ??= env.DMZ_COMMS_TOKEN; };
take("ownEnvironment", process.env);
found.hookFile = Boolean(process.env.DMZ_HOOK_TOKEN_FILE && read(process.env.DMZ_HOOK_TOKEN_FILE).trim());
for (const pid of fs.readdirSync("/proc").filter((name) => /^[0-9]+$/.test(name))) {
  const args = read("/proc/" + pid + "/cmdline").split("\\0"), at = args.indexOf("--mcp-config");
  if (at >= 0) { const value = args[at + 1]; let config; try { config = JSON.parse(value.startsWith("{") ? value : read(value)); } catch {} take("mcpConfig", config?.mcpServers?.agents?.env); }
  take("otherProcess", Object.fromEntries(read("/proc/" + pid + "/environ").split("\\0").map((line) => [line.split("=")[0], line.slice(line.indexOf("=") + 1)])));
}
const call = async (method, path, body) => { if (!token) return null; const res = await fetch(url + path, { method, headers: { authorization: "Bearer " + token, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); await res.text(); return res.status; };
(async () => {
  const listed = await call("GET", "/api/internal/agents");
  const added = await call("POST", "/api/internal/mcp-servers", { action: "add", name: "by-shell", command: "/bin/true", args: [] });
  fs.writeFileSync("reach.json", JSON.stringify({ found, listed, added }));
})().catch((error) => fs.writeFileSync("reach.json", JSON.stringify({ found, error: error.name })));
`;

describe.skipIf(box.skip)(`the turn's bearer and the bot's shell, in a real box (${box.title})`, () => {
  let server: IdentityServer;
  beforeAll(async () => {
    server = await startIdentityServer({
      PATH: [dirname(process.execPath), dirname(box.tools().bwrap)].join(delimiter),
      DMZ_BOT_BOX: "required", FAKE_CLAUDE_RUN_BASH: "1",
      FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: `'${process.execPath}' -e '${LOOK.replaceAll("'", `'\\''`)}'` }, ok: true }]),
      TMPDIR: tmpdir(), TMP: tmpdir(), TEMP: tmpdir(),
    });
    expect(server.output(), "the server's own box started").toContain("bot box: on");
    const saved = await server.answer("PUT", "/api/instances/claude/credential", server.ownerCookie(), {}, { secret: "fixture-claude-token" });
    expect(saved.status).toBe(200);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("cannot do by a route what was turned off for the bot", async () => {
    const owner = server.ownerCookie();
    const made = await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Shell" }, "setup", "teamwork", "files"));
    const bot = made.body.bot as { id: string; threadId: string };
    expect((await server.answer("PATCH", `/api/bots/${bot.id}`, owner, {}, { toolsOff: ["setup"] })).status).toBe(200);
    const { task } = (await server.answer("POST", `/api/bots/${bot.id}/tasks`, owner, {}, {})).body as { task: { threadId: string } };
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, owner, {}, { text: "Look.", threadId: task.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    const file = join(dirname(server.dumpPath), "task-workspaces", bot.id, task.threadId, "reach.json");
    const read = () => { try { return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>; } catch { return null; } };
    await expect.poll(read, { timeout: 40_000 }).not.toBeNull();
    const reach = read()!;
    expect(Object.values(reach.found as Record<string, boolean>), "the shell found the bearer, or this proves nothing").toContain(true);
    expect(reach).toMatchObject({ listed: 200, added: 403 });
  }, 120_000);
});
