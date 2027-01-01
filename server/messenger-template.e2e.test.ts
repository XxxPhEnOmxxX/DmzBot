// A bot writes first by an approved template (spec 2026-12-27-98, section 6), on a real server with a fake engine and the
// simulated service that takes free words only after someone wrote: the tool, the card, the yes and what leaves.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { serverLine } from "./server-lines.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 90_000, interval: 150 }, PHONE = "+5527999990000";
const AGREED = serverLine("en", "server.messengers.orderAgreed"), VISIT = "We come on {{when}}. Reply STOP to get no more.";
interface Line { kind: string; card?: { requestId: string; subtitle: string; options: string[]; startRequest?: object }; tool?: { name: string } }

describe("a bot that writes first where the service takes only approved templates", () => {
  let folder: string, server: IdentityServer, owner: string, bot: { id: string; threadId: string }, channel = "", token = "";
  const at = (name: string) => join(folder, name);
  const out = (): { conversation: string; text: string }[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((line) => JSON.parse(line));
  const plays = (line: object) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, kind: "templates", ...line })}\n`);
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, owner, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => {
    const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] });
    return await ok("POST", "/api/studio/apply", { operations: [operation], mark });
  };
  const revision = async () => (await ok("GET", `/api/messengers/${channel}`)).revision as number;
  const cards = async () => ((await ok("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as Line[]).filter(({ card }) => card?.startRequest);
  const env = () => (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } }).mcpConfig.mcpServers.agents.env;
  const turn = async (words: string) => {
    rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
    await ok("POST", `/api/bots/${bot.id}/messages`, { text: `hold- ${words}`, threadId: bot.threadId, sendId: randomUUID() });
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-1_500)).toContain(words); }, WAIT);
    token = env().DMZ_COMMS_TOKEN!;
  };
  const end = async () => { writeFileSync(at("release"), ""); await vi.waitFor(async () => { expect((await ok("GET", "/api/bots")).bots.find(({ id }: { id: string }) => id === bot.id).busy).toBeFalsy(); }, WAIT); };
  const tool = async (body: object) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/write-first`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ to: `Rui ${PHONE}`, matter: "The visit", ...body }) });
    return { status: answer.status, body: await answer.json() as { text?: string; error?: string } };
  };
  const template = (when: string) => ({ template: { name: "visit", fields: { when } } });

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-template-"));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    // Noon where the server is: nobody outside is written to at night by the bot itself.
    const ahead = 12 - new Date().getUTCHours();
    server = await startIdentityServer({
      TZ: `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}`,
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, DMZ_TEST_MESSENGER_PROFILES: "1",
      DMZ_WEBHOOK_PUBLIC_URL: "https://bots.example.com", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, { features: { singleLine: true } });
    owner = server.ownerCookie();
    bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot;
    await studio({ op: "add_channel", kind: "templates", name: "Office", place: { at: "company" }, bot: { bot: bot.id } });
    const [made] = (await ok("GET", "/api/messengers")).channels as Array<{ id: string; links: { id: string }[] }>;
    channel = made!.id;
    plays({ approve: { name: "visit", language: "en", category: "utility", text: VISIT, fields: ["when"], usable: true, state: "APPROVED" } });
    plays({ knows: { phone: PHONE, id: "rui", conversation: "rui" } });
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: await revision(), fields: {} });
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`)).state, server.output().slice(-1_500)).toBe("on"); }, WAIT);
    await studio({ op: "change_link", channel, revision: await revision(), link: made!.links[0]!.id, permissions: ["reply-direct", "write-contact"] });
    const listed = await vi.waitFor(async () => {
      const { templates } = await ok("GET", `/api/messengers/${channel}/templates`);
      expect(templates).toHaveLength(1);
      return templates as Array<{ mark: string; category: string }>;
    }, WAIT);
    await studio({ op: "set_channel_templates", channel, revision: await revision(), templates: [{ name: "visit", language: "en", mark: listed[0]!.mark, category: listed[0]!.category, reminder: false }] });
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("is told that free words do not go to someone new, shows the exact words of the template, and sends them on the yes", async () => {
    await turn(`ask Rui at ${PHONE} about the visit`);
    expect(env().DMZ_WRITE_FIRST).toBe("templates");
    const refused = await tool({ text: "Are you in on Monday?" });
    expect(refused).toMatchObject({ status: 409, body: { error: expect.stringContaining(VISIT) } });
    expect(await tool(template("Monday"))).toMatchObject({ status: 200 });
    await end();
    const [card] = await cards();
    expect(card!.card!.options[0]).toBe(AGREED);
    expect(card!.card!.subtitle).toContain("We come on Monday. Reply STOP to get no more.");
    expect(out()).toEqual([]);
    expect(await server.answer("POST", `/api/threads/${bot.threadId}/respond`, owner, {}, { requestId: card!.card!.requestId, behavior: "answer", message: AGREED })).toMatchObject({ status: 200 });
    await vi.waitFor(() => { expect(out().map(({ text }) => text), server.output().slice(-1_500)).toEqual(["We come on Monday. Reply STOP to get no more."]); }, WAIT);
    const audit = JSON.stringify(await ok("GET", "/api/identity/audit?limit=100"));
    expect(audit).toContain("agreed");
    expect(audit).not.toContain(PHONE);
  }, 240_000);

  it("lets an automation start by a template only once its authorisation declares that the people agreed", async () => {
    const phone = "+5527999990031";
    plays({ knows: { phone, id: "nina", conversation: "nina" } });
    const [made] = (await ok("GET", "/api/messengers")).channels as Array<{ id: string; links: { id: string }[] }>;
    await studio({ op: "change_link", channel, revision: await revision(), link: made!.links[0]!.id, permissions: ["reply-direct", "write-contact"], start: { ways: ["order", "automation"], orders: "users", perDay: 20 } });
    const hook = await ok("POST", "/api/webhooks", { name: "Visits", prompt: "hold- tell the client", botId: bot.id });
    const { id, endpointId } = hook.webhook as { id: string; endpointId: string };
    const mandate = { classes: ["send-pay"], native: "refused", outside: "refuse", writeOutside: { to: "clients", reason: "they asked", source: { kind: "event", field: "phone" }, perDay: 5 } };
    await ok("PUT", `/api/automations/${id}/mandate`, mandate);
    expect((await ok("GET", `/api/automations/${id}/mandate`)).able.writeOutsideDeclares).toBe(true);
    const had = out().length;
    const run = async (work: () => Promise<void>) => {
      rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true });
      expect((await fetch(`http://127.0.0.1:${server.port() + 1}/hooks/${endpointId}`, { method: "POST", headers: { "x-dmzbot-secret": hook.credential.secret, "content-type": "application/json" }, body: JSON.stringify({ phone }) })).status).toBe(202);
      await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), server.output().slice(-2_000)).toContain("tell the client"); }, WAIT);
      token = env().DMZ_COMMS_TOKEN!;
      try { await work(); } finally { await end(); }
    };
    await run(async () => {
      expect(await tool({ to: phone, ...template("Friday") })).toMatchObject({ status: 409, body: { error: expect.stringContaining("agreed to receive messages") } });
      expect(out()).toHaveLength(had);
    });
    expect((await ok("GET", `/api/automations/${id}/activity`)).events).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "no-consent", needsAttention: true }));
    await ok("PUT", `/api/automations/${id}/mandate`, { ...mandate, writeOutside: { ...mandate.writeOutside, agreed: true } });
    await run(async () => {
      expect(await tool({ to: phone, ...template("Friday") })).toMatchObject({ status: 200 });
      await vi.waitFor(() => { expect(out().slice(had).map(({ text }) => text), server.output().slice(-1_500)).toEqual(["We come on Friday. Reply STOP to get no more."]); }, WAIT);
    });
    const audit = (await ok("GET", "/api/identity/audit?limit=100")).events as Array<{ event: string; details?: Record<string, unknown> }>;
    expect(audit.filter(({ event }) => event === "agents.messenger-started").map(({ details }) => [details?.way, details?.relation])).toContainEqual(["automation", "agreed"]);
    expect(audit.some(({ event, details }) => event === "agents.mandate-changed" && details?.writeOutsideAgreed === true)).toBe(true);
    expect(JSON.stringify(audit)).not.toContain(phone);
  }, 240_000);
});
