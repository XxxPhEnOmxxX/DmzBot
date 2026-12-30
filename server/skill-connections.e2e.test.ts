// The two built-in skills a bot has only by a connection (2026-12-27-89), on the whole server with connections in effect:
// what the engine is given, what the preview shows and what skill_read answers.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { api, BASE, drainSharedServer, fakeClaudeDump, mintTestCapability, readJsonFileWhenReady, serverFetch, SERVER_DIR, useIndexServer } from "./testing/index-fixture.ts";
import { withOnly } from "./testing/bot-with-everything.ts";
import { loadBundledSkills } from "./skill-library.ts";

useIndexServer({ env: { NODE_OPTIONS: `--import ${pathToFileURL(join(SERVER_DIR, "testing", "connections-effect-hooks.mjs")).href}` } });

const SKILLS = ["dmzbot-docs", "social-posts"] as const;
const bodies = loadBundledSkills(join(SERVER_DIR, "..", "skills")).filter(({ manifest }) => (SKILLS as readonly string[]).includes(manifest.id));
const made: Array<{ kind: "bots" | "groups"; id: string }> = [];

const botWith = async (...connections: Array<(typeof SKILLS)[number]>) => {
  const bot = (await api("POST", "/api/bots", withOnly({ modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, requireAvailableModel: true }, ...connections))).body.bot;
  made.unshift({ kind: "bots", id: bot.id });
  return bot as { id: string; threadId: string; connections?: string[] };
};
/** All the engine was handed for the turn `send` starts. */
async function engineGot(send: () => Promise<{ status: number }>): Promise<string> {
  rmSync(fakeClaudeDump, { force: true });
  expect((await send()).status).toBe(202);
  await expect.poll(() => existsSync(fakeClaudeDump), { timeout: 15_000 }).toBe(true);
  return JSON.stringify(await readJsonFileWhenReady(fakeClaudeDump, 15_000));
}
const inRoom = async (botId: string) => {
  const room = (await api("POST", "/api/groups", { name: `Skills ${botId}`, memberIds: [botId], setup: { bulletin: "", defaultResponder: { kind: "member", botId } } })).body.group;
  made.unshift({ kind: "groups", id: room.id });
  return engineGot(() => api("POST", `/api/groups/${room.id}/messages`, { text: "dmzbot settings: write a linkedin post" }));
};
const places = {
  "a conversation": (bot: { id: string }) => engineGot(() => api("POST", `/api/bots/${bot.id}/messages`, { text: "dmzbot settings: write a linkedin post" })),
  "a room": (bot: { id: string }) => inRoom(bot.id),
  "the preview": async (bot: { id: string }) => JSON.stringify((await api("GET", `/api/bots/${bot.id}/system-prompt`)).body),
};

describe("a built-in skill on a server where connections are in effect", () => {
  afterEach(async () => {
    for (const { kind, id } of made) await api("POST", `/api/${kind}/${id}/interrupt`, {});
    for (const { kind, id } of made.splice(0)) await api("DELETE", `/api/${kind}/${id}`);
    await drainSharedServer();
  });

  it.each(Object.keys(places) as Array<keyof typeof places>)("is in %s only for a bot it is connected to", async (place) => {
    const without = await places[place](await botWith()), having = await places[place](await botWith(...SKILLS));
    for (const { manifest, instructions } of bodies) {
      expect(having).toContain(`- ${manifest.id}: `);
      expect(without).not.toContain(`- ${manifest.id}: `);
      expect(without).not.toContain(JSON.stringify(instructions).slice(-80, -1));
    }
  });

  it("is refused by skill_read to a bot it is not connected to", async () => {
    const read = async (bot: { id: string; threadId: string }, name: string) => {
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const answer = await serverFetch(`/api/internal/skill-read?name=${name}`, { headers: { authorization: `Bearer ${token}` } });
      return [answer.status, await answer.text()] as const;
    };
    const without = await botWith(), having = await botWith(...SKILLS);
    for (const { manifest } of bodies) {
      expect(await read(without, manifest.id)).toEqual([404, expect.stringContaining("request_connection")]);
      expect((await read(having, manifest.id))[0]).toBe(200);
    }
  });
});
