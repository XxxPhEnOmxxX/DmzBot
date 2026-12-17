// A person's name on the real server in server mode: it is their account's, in "you", in their new bot's greeting, in what
// their turns are told, and in the warning about a bot named like them. Nobody else is called by it.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { nameFromEmail } from "../../shared/bot-owner.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; name: string; tasks?: { threadId: string }[] };
type Line = { role: string; text?: string; tool?: { name: string } };

const linesOf = async (server: IdentityServer, cookie: string, threadId: string) =>
  ((await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body.messages ?? []) as Line[];
const botFor = async (server: IdentityServer, cookie: string, id: string) =>
  ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.id === id);

describe("a person's name on a server", () => {
  let server: IdentityServer;
  let ana: string, bia: string;
  let shared: Bot;

  const makeBot = async (cookie: string, name: string) => {
    const made = await server.answer("POST", "/api/bots", cookie, {}, { name });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    return made.body.bot as Bot;
  };
  /** What the turn a person starts in this conversation is launched with. */
  const turnOf = async (cookie: string, bot: Bot, threadId: string) => {
    rmSync(server.dumpPath, { force: true });
    const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text: "hello", threadId, sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    await expect.poll(() => existsSync(server.dumpPath), { timeout: 30_000 }).toBe(true);
    await expect.poll(() => { try { return JSON.parse(readFileSync(server.dumpPath, "utf8")) as unknown; } catch { return null; } }).not.toBeNull();
    return readFileSync(server.dumpPath, "utf8");
  };

  beforeAll(async () => {
    server = await startIdentityServer();
    ana = server.cookieFor(["bots.create", "bots.manage"]);
    bia = server.cookieFor(["bots.create"]);
    for (const [cookie, name] of [[ana, "Ana Souza"], [bia, "Bia Lima"]] as const) {
      expect((await server.answer("POST", "/api/identity/me/name", cookie, {}, { name })).status).toBe(200);
    }
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is each person's own in /api/config and /api/me", async () => {
    for (const [cookie, name] of [[ana, "Ana Souza"], [bia, "Bia Lima"]] as const) {
      expect(((await server.answer("GET", "/api/config", cookie)).body.profile as { name: string }).name).toBe(name);
      expect((await server.answer("GET", "/api/me", cookie)).body.name).toBe(name);
    }
  });

  it("greets the person whose conversation the new bot starts", async () => {
    shared = await makeBot(ana, "Scout");
    expect((await linesOf(server, ana, shared.threadId))[0]?.text).toBe("Hi Ana, I'm Scout. What would you like me to do?");
    const hers = await makeBot(bia, "Pebble");
    expect((await linesOf(server, bia, hers.threadId))[0]?.text).toBe("Hi Bia, I'm Pebble. What would you like me to do?");
  });

  it("never greets a second person of a shared bot by the first one's name", async () => {
    const share = await server.answer("PUT", `/api/bots/${shared.id}/access`, ana, {}, { everyone: "chat", people: {} });
    expect(share.status, JSON.stringify(share.body)).toBeLessThan(300);
    const seen = (await botFor(server, bia, shared.id))!;
    for (const threadId of [seen.threadId, ...(seen.tasks ?? []).map((task) => task.threadId)]) {
      expect(JSON.stringify(await linesOf(server, bia, threadId))).not.toContain("Ana Souza");
    }
    expect((await server.answer("GET", `/api/threads/${shared.threadId}/messages`, bia)).status).toBe(404);
    const made = await server.answer("POST", `/api/bots/${shared.id}/tasks`, bia, {}, {});
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const own = (made.body.task as { threadId: string }).threadId;
    expect(JSON.stringify(await linesOf(server, bia, own))).not.toContain("Ana Souza");
    const turn = await turnOf(bia, shared, own);
    expect(turn).toContain("Bia Lima");
    expect(turn).not.toContain("Ana Souza");
  }, 90_000);

  it("tells the turn who the person is", async () => {
    const turn = await turnOf(ana, shared, shared.threadId);
    expect(turn).toContain('The person in this conversation is \\"Ana Souza\\"');
  }, 90_000);

  it("warns in a bot's chat when the bot is named like a person here", async () => {
    const named = await makeBot(ana, "Bia Lima");
    await expect.poll(async () => (await linesOf(server, ana, named.threadId)).map((line) => line.tool?.name ?? "").join("\n")).toContain("notice: ");
    const notice = (await linesOf(server, ana, named.threadId)).map((line) => line.tool?.name ?? "").join("\n");
    expect(notice).toContain("Bia Lima");
  });

  it("says no name at all for someone who chose none, never one made from their address", async () => {
    const cara = server.cookieFor(["bots.create", "bots.manage"]);
    const { email } = (await server.answer("GET", "/api/identity/me", cara)).body.person as { email: string };
    const fromAddress = nameFromEmail(email);
    expect(((await server.answer("GET", "/api/config", cara)).body.profile as { name: string }).name).toBe("");
    const made = await makeBot(cara, "Nimbus");
    expect((await linesOf(server, cara, made.threadId))[0]?.text).toBe("Hi, I'm Nimbus. What would you like me to do?");
    const turn = await turnOf(cara, made, made.threadId);
    expect(turn).not.toContain("The person in this conversation is");
    expect(turn).not.toContain(fromAddress);
    const twin = await makeBot(cara, fromAddress);
    // The notice is written as the name is stored: a bot named like a chosen name has it by now (the case above).
    expect((await linesOf(server, cara, twin.threadId)).map((line) => line.tool?.name ?? "").join("\n")).not.toContain("notice: ");
  }, 90_000);

  it("reaches the person's open windows when they change it, each with their own name", async () => {
    const hers = server.stream(ana), other = server.stream(bia);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await server.answer("POST", "/api/identity/me/name", ana, {}, { name: "Ana Prado" })).status).toBe(200);
    const nameIn = (data: Record<string, unknown>) => (data.profile as { name?: string } | undefined)?.name;
    await hers.waitFor((event) => event.event === "config" && nameIn(event.data) === "Ana Prado");
    await other.waitFor((event) => event.event === "config");
    expect(other.events.filter((event) => event.event === "config").map((event) => nameIn(event.data))).not.toContain("Ana Prado");
  });
});
