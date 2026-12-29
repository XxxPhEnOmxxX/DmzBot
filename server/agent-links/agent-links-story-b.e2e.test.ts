// Story (b) of the spec (2026-12-13-14, L11), on a real server with a fake engine that holds its turns open: Gina,
// responsible for Finance, lets the agents of the people in Sales ask and give work to the group's bot; Ana, of Sales,
// asks her own agent for a second copy and reads the answer, and gets the file, where she asked; Gina sees that there was the request, from whom
// and how it ended, and never Ana's private conversation. The spec also names a line of this
// bot on the Automations screen: that screen lists what starts work with nobody asking, so a request over a link has no
// line there; who answers for the bot follows it on the link.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Task = { threadId: string; busy?: boolean; openedBy?: { kind?: string } };
type Bot = { id: string; threadId: string; defaultBot?: unknown; tasks?: Task[] };
type Dump = { prompt: unknown; systemPrompt?: string; askSocket?: string; cwd: string; mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } };

const ASKED = "SECOND-COPY-REQUEST: the second copy of the bill of client 42";

describe("story (b): a group's people ask a background bot of another group", () => {
  let server: IdentityServer;
  let owner: string, gina: string, ana: string;
  let charges: string, linkId: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-story-b-"));
  const gate = join(dir, "finish");
  const dump = join(dir, "spawn.json");
  const dumps = () => readdirSync(dir).filter((name) => name.startsWith("spawn.json.")).map((name) => join(dir, name))
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).map((file) => JSON.parse(readFileSync(file, "utf8")) as Dump);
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
  const botsOf = async (cookie: string) => (await ok(cookie, "GET", "/api/bots")).bots as Bot[];
  const messages = async (cookie: string, threadId: string) => server.answer("GET", `/api/threads/${threadId}/messages`, cookie);

  /** A person asks in a new chat of their own agent; the engine holds the turn, and its bearer is used. */
  async function asks(cookie: string, text: string) {
    writeFileSync(gate, "");
    await vi.waitFor(async () => {
      const busy = [...await botsOf(ana), ...await botsOf(gina)].flatMap((bot) => (bot.tasks ?? []).filter((task) => task.busy));
      expect(busy).toEqual([]);
    }, { timeout: 60_000, interval: 200 });
    rmSync(gate, { force: true });
    for (const name of readdirSync(dir)) if (name.startsWith("spawn.json.")) rmSync(join(dir, name), { force: true });
    const mine = (await botsOf(cookie)).find((bot) => bot.defaultBot)!;
    const threadId = ((await ok(cookie, "POST", `/api/bots/${mine.id}/tasks`, { title: text })) as { task: { threadId: string } }).task.threadId;
    expect((await server.answer("POST", `/api/bots/${mine.id}/messages`, cookie, {}, { threadId, text, sendId: `send-${text.replaceAll(/\W/g, "-")}-0001` })).status).toBeLessThan(300);
    const env = (await turnWith(text)).mcpConfig.mcpServers.agents!.env;
    const call = async (path: string, body: unknown) => {
      const res = await fetch(`${env.DMZ_HARNESS_URL}${path}`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, text: JSON.stringify(await res.json().catch(() => ({}))) };
    };
    let handed = false;
    /** A hand the server took comes back as one more turn of whoever asked. */
    const handing = async (answer: Promise<{ status: number; text: string }>) => { const got = await answer; handed ||= got.status < 300; return got; };
    return {
      threadId,
      link: (args: Record<string, unknown>) => call("/api/internal/agent-links", args),
      /** `consult`: a question, answered within the turn; else work, which starts once this turn ends. */
      hand: (message: string, consult = true) => handing(call("/api/internal/coordinate-bots", { botIds: [charges], message, consult })),
      // The next message waits for that turn, or it would be queued behind it and reach no engine of its own.
      finish: async () => {
        writeFileSync(gate, "");
        if (handed) await turnWith("own account, not verification");
      },
    };
  }

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284" });
    owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    await ok(owner, "PATCH", "/api/instances/claude", { cli: wrapper });
    gina = server.cookieFor([]);
    ana = server.cookieFor([]);
    const id = async (cookie: string) => ((await ok(cookie, "GET", "/api/identity/me")).person as { id: string }).id;
    const unit = async (name: string) => ((await ok(owner, "POST", "/api/org/units", { name })).unit as { id: string }).id;
    const sales = await unit("Sales"), finance = await unit("Finance");
    await ok(owner, "PUT", `/api/org/units/${finance}/people/${await id(gina)}`, { role: "responsible" });
    await ok(owner, "PUT", `/api/org/units/${sales}/people/${await id(ana)}`, { role: "member" });
    charges = ((await ok(owner, "POST", "/api/bots", { name: "Charges" })).bot as { id: string }).id;
    await ok(owner, "PUT", `/api/bots/${charges}/unit`, { unitId: finance });
  }, 180_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

  it("is authorised by the responsible, answered where asked, and followed by her without Ana's conversation", async () => {
    const before = await asks(ana, "Ask before anyone authorised it");
    expect((await before.hand("NO-LINK-YET")).text).toMatch(/No bot with id/);
    await before.finish();

    const giving = await asks(gina, "Let the people of Sales ask Charges");
    const given = await giving.link({ action: "invite", from_group: "Sales", with: charges, can: ["ask", "work"] });
    expect(given.status, given.text).toBe(200);
    expect(given.text).toContain("It holds now.");
    await giving.finish();

    const asking = await asks(ana, "Ana wants a second copy");
    const handed = await asking.hand(ASKED);
    expect(handed.status, handed.text).toBeLessThan(300);
    const attending = await turnWith("SECOND-COPY-REQUEST", (one) => !JSON.stringify(one.prompt).includes("Ana wants"));
    // What the link does not release is refused: nothing is asked of anyone, and who granted it is told.
    await new Promise<void>((resolve, reject) => {
      const socket = createConnection(attending.askSocket!);
      let heard = "";
      socket.on("error", reject);
      socket.on("data", (chunk) => { heard += chunk; if (heard.includes("\n")) { socket.destroy(); resolve(); } });
      socket.write(`${JSON.stringify({ t: "ask", id: "tu-story-b-1", tool: "Bash", input: { command: "cat PLANTED-LEDGER" } })}\n`);
    });
    const inbox = async (cookie: string) => JSON.stringify((await ok(cookie, "GET", "/api/inbox")));
    await vi.waitFor(async () => expect(await inbox(gina)).toContain("asked Charges for something the link does not release (Bash)"), { timeout: 60_000, interval: 200 });
    expect(await inbox(gina)).not.toContain("PLANTED-LEDGER");
    // The second copy itself: written in the turn's own folder and attached from there.
    const env = attending.mcpConfig.mcpServers.agents!.env;
    const folder = join(attending.cwd, readdirSync(attending.cwd)[0]!);
    writeFileSync(join(folder, "second-copy.txt"), "SECOND-COPY-OF-BILL-42");
    const attached = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/attach-file`, {
      method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ path: join(folder, "second-copy.txt") }),
    });
    expect(attached.status).toBeLessThan(300);
    await asking.finish();
    // The answer comes back into the conversation Ana asked in.
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("SECOND-COPY-REQUEST"));
    await vi.waitFor(async () => expect(JSON.stringify((await messages(ana, asking.threadId)).body)).toContain("reply to:"), { timeout: 60_000, interval: 200 });
    // The file arrives with it, in the message that brings the answer back.
    const sent = ((await messages(ana, asking.threadId)).body.messages as { attachments?: { name: string; path: string }[] }[])
      .flatMap((one) => one.attachments ?? []).find((one) => one.name === "second-copy.txt");
    expect(sent && readFileSync(sent.path, "utf8")).toBe("SECOND-COPY-OF-BILL-42");

    // And the work itself, the second ability the link gives.
    const working = await asks(ana, "Ana has the second copy issued");
    expect((await working.hand("ISSUE-REQUEST: issue it", false)).status).toBeLessThan(300);
    await working.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("ISSUE-REQUEST"));

    // Gina follows it: that there was the request, from whom, how it ended and what was refused. Never its words here,
    // and never Ana's conversation.
    const links = ((await ok(gina, "GET", "/api/agent-links")).links as { id: string; history?: true; to: { botId?: string } }[]);
    linkId = links.find((link) => link.to.botId === charges)!.id;
    expect(links.find((link) => link.id === linkId)).toMatchObject({ refusals: { count: 1 } });
    const history = async () => (await ok(gina, "GET", `/api/agent-links/${linkId}/requests`)).requests as { from: string; state: string; refused?: number }[];
    await vi.waitFor(async () => expect(await history()).toEqual([
      { at: expect.any(Number), from: expect.any(String), state: "answered", refused: 1 },
      { at: expect.any(Number), from: expect.any(String), state: "answered" },
    ]), { timeout: 60_000, interval: 200 });
    expect(JSON.stringify(await history())).not.toMatch(/SECOND-COPY|ISSUE-REQUEST/);
    expect((await messages(gina, asking.threadId)).status).toBeGreaterThanOrEqual(400);
    // The conversation that answered is Gina's, who granted the link; Ana reads only what came back to her.
    const answered = (await botsOf(gina)).find((bot) => bot.id === charges)!.tasks!.filter((task) => task.openedBy?.kind === "link");
    expect(answered).toHaveLength(1);
    expect(JSON.stringify((await messages(gina, answered[0]!.threadId)).body)).toContain("SECOND-COPY-REQUEST");
    expect((await messages(ana, answered[0]!.threadId)).status).toBeGreaterThanOrEqual(400);

    // Undone, there is no way left.
    await ok(gina, "POST", `/api/agent-links/${linkId}/end`);
    const after = await asks(ana, "Ana asks once it was undone");
    expect((await after.hand("AFTER-UNDONE")).text).toMatch(/No bot with id/);
    await after.finish();
  }, 240_000);
});
