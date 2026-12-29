// A website login saved from a card in a person's private chat is theirs alone on a server (2026-12-17-38): another person
// on the same bot, an admin included, is not told its account, and cannot list, change or delete it.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const dump = join(mkdtempSync(join(tmpdir(), "dmz-login-person-")), "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
const ACCOUNT = "ana.personal@acme.test";
let server: IdentityServer;
let owner: string, ana: string, bia: string;
let botId: string;

async function turn(who: string) {
  const threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, who)).body.task as { threadId: string }).threadId;
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, who, {}, { text: "open the portal", threadId })).status).toBeLessThan(300);
  let launched = "";
  await expect.poll(() => { launched = existsSync(dump) ? readFileSync(dump, "utf8") : ""; return launched.includes("DMZ_COMMS_TOKEN"); }, { timeout: 30_000 }).toBe(true);
  const token = (JSON.parse(launched) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
  const tool = (path: string, body: object) => server.answer("POST", path, undefined, { authorization: `Bearer ${token}` }, { botId, threadId, fromBotId: botId, fromThreadId: threadId, ...body });
  const stop = async () => { expect((await server.answer("POST", `/api/bots/${botId}/interrupt`, who, {}, { threadId })).status).toBeLessThan(300); };
  return { threadId, launched, tool, stop };
}
type Login = { id: string; username: string; own?: boolean };
const listed = async (who: string) => ((await server.answer("GET", "/api/vault", who)).body.logins as Login[]);
const names = async (who: string) => (await listed(who)).map((one) => one.username).sort();

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.create"]);
  bia = server.cookieFor([]);
  botId = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Shared", modelSelection: MODEL }, "browser", "credentials"))).body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  expect((await server.answer("POST", "/api/logins", owner, {}, { site: "portal.acme.test", username: "company@acme.test", password: "company-pass-1" })).status).toBe(201);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("a login saved from a sign-in card in a private chat", () => {
  it("is named to her turns alone", async () => {
    const anas = await turn(ana);
    const asked = await anas.tool("/api/internal/request-sign-in", { site: "portal.acme.test", url: "https://portal.acme.test/login" });
    expect(asked.status, JSON.stringify(asked.body)).toBeLessThan(300);
    const messages = (await server.answer("GET", `/api/threads/${anas.threadId}/messages`, ana)).body.messages as { id: string; signIn?: object }[];
    const card = messages.find((one) => one.signIn)!.id;
    const saved = await server.answer("POST", `/api/bots/${botId}/sign-in-cards/${card}/save-login`, ana, {}, { threadId: anas.threadId, username: ACCOUNT, password: "ana-pass-314159" });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await anas.stop();

    const again = await turn(ana);
    expect(again.launched).toContain(ACCOUNT);
    await again.stop();
    for (const who of [bia, owner]) {
      const theirs = await turn(who);
      expect(theirs.launched).not.toContain(ACCOUNT);
      expect(theirs.launched).toContain("company@acme.test");
      await theirs.stop();
    }
  }, 120_000);

  it("is listed for her alone, and only she deletes it", async () => {
    expect(await names(ana)).toEqual([ACCOUNT]);
    expect((await listed(ana))[0]!.own).toBe(true);
    expect(await names(bia)).toEqual([]);
    expect(await names(owner)).toEqual(["company@acme.test"]);
    expect(JSON.stringify((await server.answer("GET", "/api/logins", owner)).body)).not.toContain(ACCOUNT);
    const id = (await listed(ana))[0]!.id;
    expect((await server.answer("DELETE", `/api/vault/logins/${id}`, bia)).status).toBe(404);
    expect((await server.answer("DELETE", `/api/vault/logins/${id}`, owner)).status).toBe(404);
    expect((await server.answer("DELETE", `/api/logins/${id}`, owner)).status).toBe(404);
    expect((await server.answer("PATCH", `/api/logins/${id}`, owner, {}, { username: "taken@acme.test" })).status).toBe(404);
    const company = (await listed(owner))[0]!.id;
    expect((await server.answer("DELETE", `/api/vault/logins/${company}`, ana)).status).toBe(404);
    expect((await server.answer("DELETE", `/api/vault/logins/${id}`, ana)).status).toBe(200);
    expect(await names(ana)).toEqual([]);
    expect(await names(owner)).toEqual(["company@acme.test"]);
  }, 60_000);
});
