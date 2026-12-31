// Story (c) of the links spec (2026-12-13-14), end to end on a real server with a fake engine: a Purchases agent woken by
// another system asks a Stock agent to reserve items, each configured by its own responsible, and the answer comes back
// into the run. Without the link it does not happen, is noted and told once, and nobody is shown a card.
// A mandate can only name an agent its bot already has a link to, so here the link comes first and the name after.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Dump = { pid: string; prompt: unknown; cwd: string; mcpConfig: { mcpServers: { agents?: { env: Record<string, string> } } } };
type Turn = { threadId: string; ask: (message: string) => Promise<{ status: number; text: string }> };

describe("story (c): two agents that work alone ask each other", () => {
  let server: IdentityServer;
  let owner: string, paulo: string, rita: string;
  let purchases: string, stock: string, hook: string, delivery: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-story-c-"));
  const gate = join(dir, "finish");
  const dump = join(dir, "spawn.json");
  // A dump still being written is spawn.json.<pid>.<pid>.tmp: read as one, its "pid" would be "tmp".
  const dumps = () => readdirSync(dir).filter((name) => /^spawn\.json\.\d+$/.test(name)).map((name) => join(dir, name))
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).map((file) => ({ ...(JSON.parse(readFileSync(file, "utf8")) as Dump), pid: file.split(".").pop()! }));
  const turnWith = async (text: string, also: (one: Dump) => boolean = () => true) => {
    let found: Dump | undefined;
    await vi.waitFor(() => {
      found = dumps().findLast((one) => JSON.stringify(one.prompt).includes(text) && also(one));
      expect(found, `no engine was given "${text}"`).toBeDefined();
    }, { timeout: 60_000, interval: 100 });
    return found!;
  };
  const ok = async (cookie: string, method: string, path: string, body: unknown = {}) => {
    const answer = await server.answer(method, path, cookie, {}, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const events = async () => (await ok(paulo, "GET", `/api/automations/${hook}/activity`)).events as { type: string; reason?: string; source?: string }[];
  const inbox = async () => JSON.stringify(await ok(paulo, "GET", "/api/inbox"));
  const messages = async (cookie: string, threadId: string) => server.answer("GET", `/api/threads/${threadId}/messages`, cookie);

  /** The other system calls the webhook; the run's engine is held until `finish`. */
  async function wakes(event: string): Promise<Turn> {
    for (const name of readdirSync(dir)) if (name.startsWith("spawn.json.") || name.startsWith("finish.")) rmSync(join(dir, name), { force: true });
    const called = await fetch(delivery, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event }) });
    expect(called.status, await called.clone().text()).toBeLessThan(300);
    const run = await turnWith(event);
    const env = run.mcpConfig.mcpServers.agents!.env;
    const threadId = run.cwd.split("/").pop()!;
    return {
      threadId,
      ask: async (message) => {
        const res = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/coordinate-bots`, {
          method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" },
          body: JSON.stringify({ fromBotId: purchases, fromThreadId: threadId, botIds: [stock], message, consult: true }),
        });
        return { status: res.status, text: JSON.stringify(await res.json().catch(() => ({}))) };
      },
    };
  }
  /** Each engine process waits on its own gate, so a test can let one turn end and hold the next. */
  const release = (turn: Dump) => writeFileSync(`${gate}.${turn.pid}`, "");
  const finish = () => dumps().forEach(release);
  const idle = () => vi.waitFor(async () => {
    const bots = (await ok(owner, "GET", "/api/bots")).bots as { tasks?: { busy?: boolean }[] }[];
    expect(bots.flatMap((bot) => (bot.tasks ?? []).filter((task) => task.busy))).toEqual([]);
  }, { timeout: 60_000, interval: 200 });

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284" });
    owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `process.env.FAKE_CLAUDE_SLOW_FINISH_GATE = ${JSON.stringify(gate)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    await ok(owner, "PATCH", "/api/instances/claude", { cli: wrapper });
    paulo = server.cookieFor(["bots.trust", "webhooks.create"]);
    rita = server.cookieFor([]);
    const id = async (cookie: string) => ((await ok(cookie, "GET", "/api/identity/me")).person as { id: string }).id;
    const warehouse = ((await ok(owner, "POST", "/api/org/units", { name: "Warehouse" })).unit as { id: string }).id;
    await ok(owner, "PUT", `/api/org/units/${warehouse}/people/${await id(rita)}`, { role: "responsible" });
    stock = ((await ok(owner, "POST", "/api/bots", withOnly({ name: "Stock" }, "teamwork"))).bot as { id: string }).id;
    await ok(owner, "PUT", `/api/bots/${stock}/unit`, { unitId: warehouse });
    const buying = ((await ok(owner, "POST", "/api/org/units", { name: "Buying" })).unit as { id: string }).id;
    await ok(owner, "PUT", `/api/org/units/${buying}/people/${await id(paulo)}`, { role: "responsible" });
    // Seen by everyone, so that Stock's responsible may choose it as who asks.
    purchases = ((await ok(owner, "POST", "/api/bots", withOnly({ name: "Purchases", visibility: "everyone" }, "teamwork"))).bot as { id: string }).id;
    await ok(owner, "PUT", `/api/bots/${purchases}/unit`, { unitId: buying });
    const made = await ok(paulo, "POST", "/api/webhooks", { name: "Orders", prompt: "Work on the order.", botId: purchases });
    hook = (made.webhook as { id: string }).id;
    delivery = (made.credential as { url: string }).url;
  }, 180_000);
  afterAll(async () => { finish(); await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

  it("does not happen before there is a link: noted on the automation, its responsible told once, no card", async () => {
    const run = await wakes("ORDER-BEFORE-THE-LINK");
    for (const attempt of [await run.ask("RESERVE: ten boxes."), await run.ask("RESERVE: ten boxes.")]) expect(attempt.status, attempt.text).toBeGreaterThanOrEqual(400);
    finish();
    await idle();
    expect(await events()).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "outside-link", source: "Stock" }));
    expect((await inbox()).split("could not ask").length - 1).toBe(1);
    expect(JSON.stringify((await messages(paulo, run.threadId)).body)).not.toContain('"card"');
  }, 180_000);

  it("reserves once both responsibles configured it, continues the run, and shows each only their own side", async () => {
    // Stock's responsible creates the link; Purchases' names Stock in the mandate. Neither can do the other's part.
    const link = { toBot: stock, from: { kind: "bot", id: purchases }, can: ["ask"], rounds: 1 };
    expect((await server.answer("POST", "/api/agent-links", paulo, {}, link)).status).toBe(403);
    await ok(rita, "POST", "/api/agent-links", link);
    const mandate = { classes: [], native: "refused", outside: "refuse", mayAsk: [{ kind: "bot", id: stock }] };
    expect((await server.answer("PUT", `/api/automations/${hook}/mandate`, rita, {}, mandate)).status).toBeGreaterThanOrEqual(400);
    await ok(paulo, "PUT", `/api/automations/${hook}/mandate`, mandate);

    const run = await wakes("ORDER-TEN-BOXES");
    const asked = await run.ask("RESERVE: ten boxes of screws.");
    expect(asked.status, asked.text).toBeLessThan(300);
    const answering = await turnWith("RESERVE: ten boxes of screws.", (one) => one.cwd.split("/").pop() !== run.threadId);
    release(await turnWith("ORDER-TEN-BOXES", (one) => one.cwd.split("/").pop() === run.threadId));
    await vi.waitFor(async () => {
      const bots = (await ok(paulo, "GET", "/api/bots")).bots as { tasks?: { threadId: string; busy?: boolean }[] }[];
      const task = bots.flatMap((bot) => bot.tasks ?? []).find((one) => one.threadId === run.threadId);
      expect(task).toBeDefined();
      expect(task?.busy).toBeFalsy();
    }, { timeout: 60_000, interval: 100 });
    rmSync(`${gate}.${(await turnWith("ORDER-TEN-BOXES", (one) => one.cwd.split("/").pop() === run.threadId)).pid}`, { force: true });
    release(answering);
    // The answer comes back into the run that asked, which goes on.
    await turnWith("reply to:", (one) => one.cwd.split("/").pop() === run.threadId && JSON.stringify(one.prompt).includes("RESERVE"));
    // The resumed turn is still the same request: the link's one round is spent.
    const again = await run.ask("RESERVE: ten more boxes.");
    expect(again.status, again.text).toBeGreaterThanOrEqual(400);
    expect(again.text).toContain("limit of rounds");
    finish();
    await idle();
    expect(await events()).toContainEqual(expect.objectContaining({ type: "peer-asked", source: "Stock" }));

    // Stock's responsible follows the request without its words in the list, and reads the link's own conversation.
    type Listed = { id: string; to: { botId?: string }; conversation?: { threadId: string } };
    const [theirs] = ((await ok(rita, "GET", "/api/agent-links")).links as Listed[]).filter((one) => one.to.botId === stock);
    const followed = await ok(rita, "GET", `/api/agent-links/${theirs!.id}/requests`);
    expect(followed.requests).toMatchObject([{ state: "answered", from: "Purchases" }]);
    expect(JSON.stringify(followed)).not.toContain("screws");
    const served = theirs!.conversation!.threadId;
    expect(JSON.stringify((await messages(rita, served)).body)).toContain("screws");
    // Neither reads the other's: not the run, not the automation, not the conversation that answered.
    expect((await messages(rita, run.threadId)).status).toBeGreaterThanOrEqual(400);
    expect((await server.answer("GET", `/api/automations/${hook}/activity`, rita)).status).toBeGreaterThanOrEqual(400);
    expect((await messages(paulo, served)).status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify((await messages(paulo, run.threadId)).body)).not.toContain('"card"');
  }, 240_000);
});
