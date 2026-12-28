// The responsible's yes to what a routine sends (ADR 0021), through the real doors of a mailbox and of a connected app:
// both ask the mandate twice, the second time right before it goes. On a real server with a stand-in mail server and a
// stand-in Composio project, so nothing leaves the machine.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startFakeComposioProject, type FakeComposioProject } from "./testing/fake-composio-project.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Bridge = { command: string; args: string[]; env: Record<string, string> };
type Mounted = Record<string, Bridge>;
type Pending = { id: string; tool: string; target?: string };
type Answer = { text: string; isError: boolean };

const dir = mkdtempSync(join(tmpdir(), "dmz-yes-once-"));
const gate = join(dir, "finish"), mailLog = join(dir, "mail.jsonl");
let server: IdentityServer, fake: FakeComposioProject, ana: string, botId: string;

const ok = async (method: string, path: string, body: unknown = {}, cookie = ana) => {
  const answer = await server.answer(method, path, cookie, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body as any;
};
const mails = () => (existsSync(mailLog) ? readFileSync(mailLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { sent?: string; to?: string[] }).filter((one) => one.sent).map((one) => one.to) : []);
const appCalls = () => fake.toolCalls.flatMap((one) => one.slugs).filter((slug) => slug === "GMAIL_SEND_EMAIL");

/** A routine of Ana's that waits for her about whatever is outside its mandate. */
async function routine(name: string) {
  const { id } = (await ok("POST", "/api/routines", { name, prompt: `Work on ${name}.`, botId, runOn: "computer", enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } })).routine as { id: string };
  await ok("PUT", `/api/automations/${id}/mandate`, { classes: [], native: "refused", outside: "wait" });
  const status = async () => ((await ok("GET", "/api/routines")).runs as { routineId: string; status: string; createdAt: number }[]).filter((run) => run.routineId === id).sort((a, b) => b.createdAt - a.createdAt)[0]?.status;
  /** The tools of the turn that `begin` starts. */
  const turn = async (begin: () => Promise<unknown>): Promise<Mounted> => {
    rmSync(gate, { force: true });
    rmSync(server.dumpPath, { force: true });
    await begin();
    let mounted: Mounted | undefined;
    await expect.poll(() => {
      try { mounted = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig?: { mcpServers?: Mounted } }).mcpConfig?.mcpServers; } catch { /* not started yet */ }
      return Object.keys(mounted ?? {});
    }, { timeout: 60_000 }).toEqual(expect.arrayContaining(["agents", "email", "own_apps"]));
    return mounted!;
  };
  return {
    status, turn,
    start: () => turn(() => ok("POST", `/api/routines/${id}/run`)),
    finish: async (wanted: string) => { writeFileSync(gate, ""); await expect.poll(status, { timeout: 60_000 }).toBe(wanted); },
    pendings: async (): Promise<Pending[]> => (await ok("GET", `/api/automations/${id}/activity`)).pendings,
    allow: (pending: Pending) => ok("POST", `/api/automations/${id}/pendings/${pending.id}`, { allow: true }),
    deny: (pending: Pending) => ok("POST", `/api/automations/${id}/pendings/${pending.id}`, { allow: false }),
  };
}

/** One tool call through a bridge, started as the engine would start it. */
async function call(bridge: Bridge, name: string, args: Record<string, unknown>): Promise<Answer> {
  const child = spawn(bridge.command, ["--experimental-strip-types", "--no-warnings", ...bridge.args], { env: { ...process.env, ...bridge.env }, stdio: "pipe" });
  const frames: { id?: number; result?: { isError?: boolean; content?: { text?: string }[] } }[] = [];
  createInterface({ input: child.stdout }).on("line", (line) => frames.push(JSON.parse(line)));
  const rpc = async (id: number, method: string, params: unknown) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    await expect.poll(() => frames.some((frame) => frame.id === id), { timeout: 30_000 }).toBe(true);
    return frames.find((frame) => frame.id === id)!;
  };
  try {
    await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    const { result } = await rpc(2, "tools/call", { name, arguments: args });
    return { text: result?.content?.[0]?.text ?? "", isError: result?.isError === true };
  } finally { child.kill(); }
}
const email = (mounted: Mounted, to: string) => call(mounted.email!, "EMAIL_SEND_MESSAGE", { to: [to], subject: "Hi", text: "Hi" });
const app = (mounted: Mounted, ...to: string[]) => call(mounted.own_apps!, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: to.map((one) => ({ tool_slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: one, subject: "Hi", body: "Hi" } })) });

beforeAll(async () => {
  fake = await startFakeComposioProject("ak_fake_project");
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/fake-mail-hooks.mjs", import.meta.url).href}`, DMZ_TEST_MAIL_LOG: mailLog,
    DMZ_TEST_BOT_BOX_KEY: "TestOnly_yes-once_0123456789abcdefABCDEF", DMZ_TEST_PERSONAL_BOX: "1",
    DMZ_COMPOSIO_API: fake.api, DMZ_COMPOSIO_TOOLKITS_API: fake.api,
    FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
  });
  await ok("PATCH", "/api/config", { composio: { apiKey: "ak_fake_project" } }, server.ownerCookie());
  ana = server.cookieFor(["bots.manage", "bots.create", "bots.trust", "connections.own", "routines.create"]);
  botId = ((await ok("GET", "/api/bots")).bots as { id: string; defaultBot?: unknown }[]).find((bot) => bot.defaultBot)!.id;
  await ok("POST", "/api/team/my-connections/apps/gmail/connect");
  fake.connect(fake.links.at(-1)!.user, "gmail");
  await ok("POST", "/api/email/accounts", { address: "ana@shop.example", password: "ana-mail-secret-7391", imapHost: "8.8.8.8", smtpHost: "8.8.4.4", smtpPort: 465 });
}, 180_000);
afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); await fake?.close(); rmSync(dir, { recursive: true, force: true }); });

describe("what a routine sends once its responsible allowed it", () => {
  it("sends the mail once, and asks again about the next one", async () => {
    const letters = await routine("Letters");
    expect(await email(await letters.start(), "carla@shop.example")).toMatchObject({ isError: true });
    await letters.finish("waiting");
    const [asked, ...others] = await letters.pendings();
    expect([asked?.tool, others]).toEqual(["EMAIL_SEND_MESSAGE", []]);
    expect(mails()).toEqual([]);

    const mounted = await letters.turn(() => letters.allow(asked!));
    expect(await email(mounted, "carla@shop.example")).toEqual({ isError: false, text: expect.any(String) });
    expect(mails()).toEqual([["carla@shop.example"]]);
    // The yes was for that one.
    expect(await email(mounted, "carla@shop.example"), "the same again").toMatchObject({ isError: true });
    expect(mails()).toHaveLength(1);
    await letters.finish("waiting");
    expect((await letters.pendings()).map((one) => one.id)).not.toContain(asked!.id);
  }, 240_000);

  it("runs an app's call once, also one that does two things, each allowed", async () => {
    const posts = await routine("Posts");
    expect(await app(await posts.start(), "carla@shop.example")).toEqual({ isError: true, text: expect.stringContaining("waiting for the person responsible") });
    await posts.finish("waiting");
    const first = await posts.pendings();
    expect(first.map((one) => one.tool)).toEqual(["GMAIL_SEND_EMAIL"]);
    expect(appCalls()).toEqual([]);
    const mounted = await posts.turn(() => posts.allow(first[0]!));
    expect(await app(mounted, "carla@shop.example")).toMatchObject({ isError: false });
    expect(appCalls()).toHaveLength(1);

    expect(await app(mounted, "davi@shop.example", "edu@shop.example")).toMatchObject({ isError: true });
    await posts.finish("waiting");
    const two = await posts.pendings();
    expect(two.map((one) => one.tool), "both are asked at once").toEqual(["GMAIL_SEND_EMAIL", "GMAIL_SEND_EMAIL"]);
    await posts.allow(two[0]!);
    const after = await posts.turn(() => posts.allow(two[1]!));
    expect(await app(after, "davi@shop.example", "edu@shop.example")).toMatchObject({ isError: false });
    expect(appCalls()).toHaveLength(3);

    // One allowed and one refused: the call of both sends nothing and says so, and the allowed one still goes by itself.
    expect(await app(after, "fabi@shop.example", "gil@shop.example")).toMatchObject({ isError: true });
    await posts.finish("waiting");
    const split = await posts.pendings();
    expect(split).toHaveLength(2);
    await posts.allow(split.find(({ target }) => target?.includes("fabi"))!);
    const mixed = await posts.turn(() => posts.deny(split.find(({ target }) => target?.includes("gil"))!));
    expect(await app(mixed, "fabi@shop.example", "gil@shop.example")).toEqual({ isError: true, text: expect.stringMatching(/gil@shop\.example.*only the others/) });
    expect(appCalls()).toHaveLength(3);
    expect(await app(mixed, "fabi@shop.example")).toMatchObject({ isError: false });
    expect(appCalls()).toHaveLength(4);
    await posts.finish("completed");
  }, 240_000);
});
