// The browser a bot's subjects share, on the real server and a real Chrome: a turn sees only what it opened, all of it is
// gone however the turn ends, and the sign-in stays. Nothing opens a subject's conversation yet, so the test marks two on disk.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createHarnessClient } from "../drivers/agents-client.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { hostTimeout } from "../testing/host-timeout.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { openWorkLines } from "../work-lines/lines.ts";
import { isOutsideMark } from "../../shared/outside-mark.ts";
import { CHROME } from "./cdp/testing/real-chrome.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const suite = CHROME && process.platform === "linux" ? describe : describe.skip;

suite("the browser a bot's subjects share, on the real server", () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-subject-tabs-e2e-")), gate = join(folder, "finish");
  let server: IdentityServer, site: Server, url = "", dataDir = "", owner = "", bot: { id: string }, first = "", second = "";
  /** Pages open now, by path: each holds a request until its tab closes. */
  const pages = new Map<string, number>();
  let slowOpen = 0;

  const send = async (method: string, path: string, body?: unknown) => {
    const result = await server.answer(method, path, owner, {}, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body)}`).toBeLessThan(300);
    return result.body as Record<string, any>;
  };
  const idle = (threadId: string) => vi.waitFor(async () => expect(((await send("GET", "/api/bots")).bots as { id: string; tasks: { threadId: string; busy?: boolean }[] }[])
    .find((one) => one.id === bot.id)!.tasks.find((task) => task.threadId === threadId)?.busy ?? false).toBe(false), { timeout: 60_000, interval: 100 });
  const say = (threadId: string, text: string) => send("POST", `/api/bots/${bot.id}/messages`, { text, threadId, sendId: randomUUID() });

  /** A turn held open, and its own browser tools. */
  async function turn(threadId: string) {
    const text = `Look it up ${randomUUID()}`;
    rmSync(gate, { force: true });
    rmSync(server.dumpPath, { force: true });
    await say(threadId, text);
    let given = "";
    await vi.waitFor(() => { given = readFileSync(server.dumpPath, "utf8"); expect(JSON.stringify(JSON.parse(given))).toContain(text); }, { timeout: 60_000, interval: 100 });
    const { mcpServers } = (JSON.parse(given) as { mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } }).mcpConfig;
    expect(Object.keys(mcpServers), "a subject's turn has the browser").toContain("browser");
    const { env } = mcpServers.browser!, client = createHarnessClient(env.DMZ_HARNESS_URL!, env[harnessMcpTokenEnv("browser")]!);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const { body } = await client.apiResponse("/api/internal/browser/mcp", { method: "POST", body: JSON.stringify({ method: "tools/call", params: { name: `agent_browser_${name}`, arguments: args } }) });
      return ((body as { result?: { content: { text?: string }[] } }).result?.content ?? [{ text: JSON.stringify(body) }]).map((part) => part.text ?? "").join("\n");
    };
    const status = async () => {
      // What the browser says comes marked as outside data, ahead of it.
      const text = (await call("status")).split("\n").filter((line) => !isOutsideMark(line)).join("\n");
      expect(text, "the browser's status").toMatch(/^\{/);
      return JSON.parse(text.split("\n")[0]!) as { tabs: { tab: string; url: string }[]; downloads: { fileName: string }[] };
    };
    return { text, call, status };
  }
  const downloads = () => {
    const root = join(dataDir, "browser", "downloads");
    return existsSync(root) ? readdirSync(root, { recursive: true, encoding: "utf8" }).filter((name) => name.includes("--entry/")) : [];
  };
  const finish = (how = "finish") => writeFileSync(gate, how);

  beforeAll(async () => {
    site = createServer((req, res) => {
      const { pathname } = new URL(req.url!, "http://site");
      if (pathname.startsWith("/hold")) {
        const page = pathname.slice(5);
        pages.set(page, (pages.get(page) ?? 0) + 1);
        res.on("close", () => pages.set(page, pages.get(page)! - 1));
        res.writeHead(200, { "content-type": "text/plain" });
        res.write("open");
      } else if (pathname === "/file" || pathname === "/slow") {
        const slow = pathname === "/slow";
        res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename=${slow ? "slow.bin" : "one.txt"}`, ...(slow ? { "content-length": "1000000" } : {}) });
        if (!slow) return void res.end("sardine");
        slowOpen++;
        res.on("close", () => { slowOpen--; });
        res.write("x".repeat(70_000));
      } else {
        res.writeHead(200, { "content-type": "text/html", ...(pathname === "/sign-in" ? { "set-cookie": "sid=kept; Path=/" } : {}) });
        res.end(`<!doctype html><title>${pathname}</title><a id="file" href="/file">file</a> <a id="slow" href="/slow">slow</a> <a id="pop" href="/popup" target="_blank">pop</a><p>cookie ${req.headers.cookie ?? "none"}</p>
          <script>fetch("/hold${pathname}"); ${pathname === "/ask" ? 'addEventListener("beforeunload", (event) => event.preventDefault());' : ""}</script>`);
      }
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
    writeFileSync(gate, "finish");
    server = await startIdentityServer({
      // The fixture's PATH is only the folder of this Node; an installed Google Chrome is a shell script that needs the system's own programs.
      PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter),
      FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, DMZ_TEST_STALL_CLOCK: "1", DMZ_CHROME_PATH: CHROME!, ...(process.env.DMZ_BROWSER_SANDBOX ? { DMZ_BROWSER_SANDBOX: process.env.DMZ_BROWSER_SANDBOX } : {}) });
    owner = server.ownerCookie();
    await send("PATCH", "/api/config", { features: { browser: true } });
    await send("POST", "/api/agent-addresses", { use: "browser", address: url });
    bot = (await send("POST", "/api/bots", withOnly({ name: "Support" }, "browser"))).bot;
    await send("PATCH", `/api/bots/${bot.id}`, { computer: "browser" });
    const open = async (title: string) => {
      const { threadId } = (await send("POST", `/api/bots/${bot.id}/tasks`, { title })).task as { threadId: string };
      await say(threadId, title);
      await vi.waitFor(async () => expect(JSON.stringify(await send("GET", `/api/threads/${threadId}/messages`))).toContain("reply to"), { timeout: 60_000, interval: 100 });
      await idle(threadId);
      return threadId;
    };
    first = await open("First");
    second = await open("Second");
    await server.restart((folderOf) => {
      dataDir = folderOf;
      // Opened by a person, they have a line of theirs, which an entry channel's never had.
      const lines = openWorkLines(dataDir);
      for (const threadId of [first, second]) lines.forgetThread(threadId);
      lines.close();
      const file = join(dataDir, "bots.json");
      type Saved = { id: string; tasks: { threadId: string; openedBy?: unknown }[] };
      const saved = JSON.parse(readFileSync(file, "utf8")) as Saved[] | { bots: Saved[] };
      const marked = (Array.isArray(saved) ? saved : saved.bots).find((one) => one.id === bot.id)!.tasks.filter((task) => task.threadId === first || task.threadId === second);
      expect(marked).toHaveLength(2);
      for (const task of marked) task.openedBy = { kind: "channel", botId: bot.id, name: "Support", at: 1 };
      writeFileSync(file, JSON.stringify(saved));
    });
  }, hostTimeout(240_000));

  // A test that failed leaves its turn open, and the next one, or its own retry, would wait behind it.
  afterEach(async () => {
    finish();
    await idle(first);
    await idle(second);
  }, hostTimeout(150_000));

  afterAll(async () => {
    try { await server?.stop(); } finally {
      site?.closeAllConnections();
      site?.close();
      await removeTempDir(folder);
    }
  });

  it("starts no Chrome for a turn that never calls the browser", async () => {
    await turn(first);
    finish();
    await idle(first);
    expect(existsSync(join(dataDir, "browser", "profiles"))).toBe(false);
  }, hostTimeout(90_000));

  const open = () => [slowOpen, ...["/one", "/popup", "/ask"].map((page) => pages.get(page) ?? 0)];
  const stall = () => join(dataDir, "stall-turns");
  it.each([
    ["its answer", async () => finish()],
    ["an error", async () => finish("fail")],
    ["a person's stop", async () => { await send("POST", `/api/bots/${bot.id}/interrupt`, { threadId: first }); }],
    ["the stall watchdog", async () => writeFileSync(stall(), "")],
  ] as const)("closes the turn's tabs and drops its downloads at %s, one still running included", async (_how, end) => {
    const one = await turn(first);
    await one.call("open", { url: `${url}/one` });
    await one.call("click", { selector: "#file" });
    await one.call("click", { selector: "#pop" });
    // The popup is in before /ask opens, or it could take the front from it.
    await vi.waitFor(async () => expect((await one.status()).tabs.map((entry) => new URL(entry.url).pathname).sort()).toEqual(["/one", "/popup"]), { timeout: 15_000 });
    const { tab } = (await one.status()).tabs.find((entry) => entry.url.endsWith("/one"))!;
    await one.call("click", { selector: "#slow", tab });
    // A page that asks before it is left must not outlive its turn either; it asks only once someone acted on it.
    await one.call("tabs", { action: "new", url: `${url}/ask` });
    await one.call("click", { selector: "p" });
    await vi.waitFor(async () => expect((await one.status()).downloads.map((entry) => entry.fileName)).toEqual(["one.txt"]), { timeout: 15_000 });
    await vi.waitFor(() => expect(open()).toEqual([1, 1, 1, 1]), { timeout: 15_000 });
    // Chrome writes the file of the one still running a moment after the site was asked for it, and the click does not wait for that.
    await vi.waitFor(() => expect(downloads().length).toBeGreaterThanOrEqual(3), { timeout: 15_000 });
    try {
      await end();
      await vi.waitFor(() => expect([open(), downloads()]).toEqual([[0, 0, 0, 0], []]), { timeout: 30_000 });
    } finally { rmSync(stall(), { force: true }); }
    finish();
    await idle(first);
    const two = await turn(second);
    expect(await two.status()).toMatchObject({ tabs: [], downloads: [] });
    expect(await two.call("snapshot", { tab })).toContain(`There is no tab ${tab}.`);
    finish();
    await idle(second);
  }, hostTimeout(180_000));

  it("keeps a sign-in for the bot's other subjects, also when the server restarts under an open turn, and nothing else of it", async () => {
    const one = await turn(first);
    await one.call("open", { url: `${url}/sign-in` });
    await one.call("click", { selector: "#file" });
    await vi.waitFor(async () => expect((await one.status()).downloads).toHaveLength(1), { timeout: 15_000 });
    finish();
    await idle(first);
    const two = await turn(second);
    expect(await two.call("open", { url: `${url}/two` })).toContain("sid=kept");
    await server.restart(() => {
      // As a stop with no time to clean up would leave it.
      const [name = "0--entry"] = readdirSync(join(dataDir, "browser", "downloads")).filter((entry) => entry.endsWith("--entry"));
      mkdirSync(join(dataDir, "browser", "downloads", name, "id"), { recursive: true });
      writeFileSync(join(dataDir, "browser", "downloads", name, "id", "left.txt"), "sardine");
    });
    expect(downloads(), "deleted as the server starts").toEqual([]);
    // The server starts the cut turn again by itself, a moment after it answers: until then the conversation looks idle.
    finish();
    await vi.waitFor(async () => expect((await send("GET", `/api/threads/${second}/messages`)).messages.some((line: { role: string; text?: string }) => line.role === "bot" && line.text?.includes(two.text)),
      "the cut turn ran again").toBe(true), { timeout: 60_000, interval: 100 });
    await idle(second);
    const again = await turn(first);
    expect((await again.status()).tabs).toEqual([]);
    expect(await again.call("open", { url: `${url}/three` })).toContain("sid=kept");
    expect((await again.status()).tabs.map((entry) => entry.url)).toEqual([`${url}/three`]);
    await vi.waitFor(() => expect(pages.get("/two")).toBe(0), { timeout: 15_000 });
    finish();
    await idle(first);
  }, hostTimeout(180_000));

  it("shows no live view of it", async () => {
    expect((await server.answer("GET", `/api/bots/${bot.id}/browser/live?threadId=${first}`, owner)).status).toBe(409);
  });
});
