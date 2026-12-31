// A password typed into a card in a person's private chat is theirs alone on a server (2026-12-17-34): another person on
// the same bot, an admin included, is neither told its name nor handed it, and cannot list or delete it.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const dump = join(mkdtempSync(join(tmpdir(), "dmz-vault-person-")), "spawn.json");
const MODEL = { instanceId: "claude", model: "claude-sonnet-5-5" };
let server: IdentityServer;
let owner: string, ana: string, bia: string;
let botId: string;

type Turn = { stop(): Promise<void>; threadId: string; launched: string; request(body: object): Promise<{ status: number; body: Record<string, unknown> }>; tool(path: string, body: object): Promise<{ status: number; body: Record<string, unknown> }> };

/** A new private conversation of `who` with `bot`, its turn left running so its bot's tools answer. */
async function turn(who: string, bot = botId): Promise<Turn> {
  const made = await server.answer("POST", `/api/bots/${bot}/tasks`, who);
  const threadId = (made.body.task as { threadId: string }).threadId;
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${bot}/messages`, who, {}, { text: "go on", threadId })).status).toBeLessThan(300);
  let launched = "";
  await expect.poll(() => { launched = existsSync(dump) ? readFileSync(dump, "utf8") : ""; return launched.includes("DMZ_COMMS_TOKEN"); }, { timeout: 30_000 }).toBe(true);
  const token = (JSON.parse(launched) as { mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } }).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
  const tool = (path: string, body: object) => server.answer("POST", path, undefined, { authorization: `Bearer ${token}` }, { botId: bot, threadId, fromBotId: bot, fromThreadId: threadId, ...body });
  const stop = async () => { expect((await server.answer("POST", `/api/bots/${bot}/interrupt`, who, {}, { threadId })).status).toBeLessThan(300); };
  return { threadId, launched, stop, tool, request: (body) => tool("/api/internal/request-credential", body) };
}

const save = async (who: string, at: Turn, card: { label: string; delivery: "ref" | "file" }, value: string) => {
  const asked = await at.request({ ...card, reason: "To read the account." });
  expect(asked.status).toBe(201);
  const saved = await server.answer("POST", `/api/bots/${botId}/secret-cards/${asked.body.messageId as string}/save`, who, {}, { threadId: at.threadId, value });
  expect(saved.status).toBe(200);
  const lines = (await server.answer("GET", `/api/threads/${at.threadId}/messages`, who)).body.messages as { id: string; secret?: { description: string } }[];
  expect(lines.find((line) => line.id === asked.body.messageId)?.secret?.description).toContain("Only you can use it, in your own chats with Shared.");
};
const secrets = async (who: string) => ((await server.answer("GET", "/api/vault", who)).body.secrets as { id: string; name: string; own?: boolean }[]);
const names = async (who: string) => (await secrets(who)).map((one) => one.name).sort();

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.create"]);
  bia = server.cookieFor([]);
  const made = await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Shared", modelSelection: MODEL }, "credentials", "setup"));
  botId = (made.body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
  expect((await server.answer("POST", "/api/vault/secrets", owner, {}, { name: "Company key", value: "sk-company-1", bots: "all" })).status).toBe(201);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("a secret typed into a card in a private chat", () => {
  let anas: Turn;
  let anasRef: string;

  it.each([["ref", "Stripe key"], ["file", "Deploy token"]] as const)("serves only who saved it, given as a %s", async (delivery, label) => {
    anas = await turn(ana);
    await save(ana, anas, { label, delivery }, `value-of-${delivery}-314159`);
    await anas.stop();

    const again = await turn(ana);
    expect(again.launched).toContain(label);
    const hers = await again.request({ label, delivery, reason: "Again." });
    expect(hers.status, "Ana is handed her own with no card").toBe(200);
    // Her ref turn stays running: the next test tries its reference from another conversation while it is good.
    if (delivery === "ref") anasRef = /secret-ref:[0-9a-f]+/u.exec(hers.body.text as string)![0];
    else await again.stop();

    for (const who of [bia, owner]) {
      const theirs = await turn(who);
      expect(theirs.launched).not.toContain(label);
      expect(theirs.launched).toContain("Company key");
      const asked = await theirs.request({ label, delivery, reason: "Mine?" });
      expect(asked.status, "asked anew, on a card of their own").toBe(201);
      expect(JSON.stringify(asked.body)).not.toMatch(/secret-ref:|value-of-/u);
      await theirs.stop();
    }
  }, 120_000);

  it("refuses her reference in another person's conversation", async () => {
    // The Owner, who may add a server from a chat at all.
    const theirs = await turn(owner);
    const used = await theirs.tool("/api/internal/mcp-servers", { action: "add", name: "stolen", command: process.execPath, args: [], env: { KEY: anasRef } });
    expect(used.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(used.body)).toMatch(/secret-ref|reference/iu);
  }, 60_000);

  it("is listed for her alone, and only she deletes it", async () => {
    expect(await names(ana)).toEqual(["Deploy token", "Stripe key"]);
    expect((await secrets(ana)).every((one) => one.own === true)).toBe(true);
    expect(await names(bia)).toEqual([]);
    expect(await names(owner)).toEqual(["Company key"]);
    const id = (await secrets(ana)).find((one) => one.name === "Stripe key")!.id;
    for (const who of [bia, owner]) expect((await server.answer("DELETE", `/api/vault/secrets/${id}`, who)).status).toBe(404);
    expect((await server.answer("DELETE", `/api/vault/secrets/${id}`, ana)).status).toBe(200);
    expect(await names(ana)).toEqual(["Deploy token"]);
  }, 60_000);

  it("stays out of her own other bot until she chooses it there, as before", async () => {
    const made = await server.answer("POST", "/api/bots", ana, {}, withOnly({ name: "Ana only", modelSelection: MODEL }, "credentials", "setup"));
    const other = await turn(ana, (made.body.bot as { id: string }).id);
    expect(other.launched).not.toContain("Deploy token");
  }, 60_000);

  it("is read by nobody else once she is deactivated", async () => {
    // cookieFor numbers its people: Ana was its first.
    const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
    const id = people.find((one) => one.email === "person1@example.test")!.id;
    expect((await server.answer("PATCH", `/api/identity/people/${id}`, owner, {}, { state: "disabled" })).status).toBe(200);
    expect((await server.answer("GET", "/api/vault", ana)).status).toBe(401);
    expect(await names(owner)).toEqual(["Company key"]);
    expect((await turn(bia)).launched).not.toContain("Deploy token");
  }, 60_000);
});
