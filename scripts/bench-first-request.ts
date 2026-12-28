// The bytes of a new conversation's first request, for each capability profile. Isolated fixture, no real provider: the
// installed Claude CLI runs with a made-up key against a local server that records the request and refuses it, and
// openai-compat talks to the same server.
//
// Usage, from the repository root: node scripts/bench-first-request.ts <out.json> [text]
//   text            only the prompt's text, to compare two commits (ids and the time differ between runs)
//   ONLY=a,b        only these cases        SKIP_CLAUDE=1, SKIP_COMPAT=1   leave an engine out
//   REPLACE=1       our prompt in place of Claude Code's own, as the survey of 2026-12-22 seems to have measured
//   CLAUDE_BIN      the CLI (default: claude, from PATH); slice 2 of 2026-12-16-03 measured 2.1.356
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isConnectionId, type ConnectionId } from "../shared/connections.ts";
import { TOOL_GROUPS } from "../shared/tool-groups.ts";
import { fixtureFetch } from "../server/testing/fixture-fetch.ts";
import { launchVerificationServer, runControlDmz as control } from "./control-dmz.ts";

const out = process.argv[2], textOnly = process.argv[3] === "text";
if (!out) throw new Error("usage: node scripts/bench-first-request.ts <out.json> [text]");
const runControlDmz = control as (args: string[], options: { env: NodeJS.ProcessEnv }) => Promise<any>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let sink: ((path: string, body: string) => void) | null = null;
const stub = createServer((req, res) => {
  const chunks: Buffer[] = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8"), path = req.url ?? "";
    sink?.(path, body);
    if (path.endsWith("/models")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ data: [{ id: "m1" }] })); }
    if (path.includes("/chat/completions")) {
      res.setHeader("content-type", "text/event-stream");
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`); return res.end();
    }
    res.statusCode = 400; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "stub" } }));
  });
});
await new Promise<void>((r) => stub.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${(stub.address() as any).port}`;
const f = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" });
const env = f.auth!.env, rows: any[] = [];
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fixtureFetch(`${f.info.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, f.auth!);
  const j = await r.json() as any; if (!r.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(j)}`); return j;
};
const B = (s: string) => Buffer.byteLength(s);
const DENY = ["mcp:agents:show_widget", "mcp:agents:update_widget", "mcp:agents:session_search", "mcp:agents:session_read", "mcp:agents:request_credential"];
/** A bot with only what every bot has and `ids`, said with today's switches (2026-12-27-89). */
const connected = (...ids: ConnectionId[]) => ({
  toolsOff: TOOL_GROUPS.filter((id) => isConnectionId(id) && !ids.includes(id)),
  browser: ids.includes("browser"), computer: ids.includes("computer") ? null : "off",
});
const ONLY = process.env.ONLY?.split(",");
const ALL: Array<[string, boolean, object]> = textOnly
  ? [["all on", false, {}], ["chief, all on", true, {}], ["empty toolScope", false, { toolScope: {} }], ["toolScope denies 5", false, { toolScope: { deny: DENY } }], ["no memory", false, { memoryEnabled: false }]]
  : [["default", false, {}], ["support", false, { capabilityProfile: "support" }], ["analyst", false, { capabilityProfile: "analyst" }], ["chief, default", true, {}], ["chief", true, { capabilityProfile: "chief" }], ["no memory", false, { memoryEnabled: false }],
    ...["files", "web", "subagents"].map((id): [string, boolean, object] => [`no ${id}`, false, { toolsOff: [id] }]),
    ["minimum", false, connected()], ["minimum with data and web", false, connected("data", "web")], ["minimum with files web and browser", false, connected("files", "web", "browser")],
    ["support without files and subagents", false, { capabilityProfile: "support", toolsOff: ["files", "subagents"] }],
    ["support, no natives", false, { capabilityProfile: "support", toolsOff: ["files", "web", "subagents"] }]];
const claudeBody = async (d: any): Promise<any> => {
  const home = join(f.info.dataDir, `cli-${Math.random().toString(36).slice(2)}`); mkdirSync(home, { recursive: true });
  const file = join(home, "sys.txt"); writeFileSync(file, d.systemPromptFile);
  const mcp = join(home, "mcp.json"); writeFileSync(mcp, JSON.stringify(d.mcpConfig));
  const argv = [...d.argv]; const drop = (flag: string, n: number) => { const i = argv.indexOf(flag); if (i >= 0) argv.splice(i, n); };
  drop("--permission-prompt-tool", 2); drop("--permission-mode", 2); drop("--allow-dangerously-skip-permissions", 1); drop("--settings", 2); drop("--mcp-config", 2); drop("--session-id", 2);
  argv.push("--mcp-config", mcp, process.env.REPLACE ? "--system-prompt-file" : "--append-system-prompt-file", file, "-p");
  const clean = Object.fromEntries(Object.entries(d.env as Record<string, string>).filter(([k]) => !k.startsWith("FAKE_") && !k.startsWith("CLAUDE_CODE_SDK") && !k.startsWith("DMZ_")));
  const got = new Promise<any>((resolve) => { sink = (path, body) => { if (path.includes("/v1/messages") && !path.includes("count_tokens")) { try { const j = JSON.parse(body); if (j.tools?.length > 3) resolve({ body, j }); } catch {} } }; });
  const child = spawn(process.env.CLAUDE_BIN ?? "claude", argv, { cwd: d.cwd, env: { ...clean, PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: home, ANTHROPIC_BASE_URL: origin, ANTHROPIC_API_KEY: "sk-ant-fictitious", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ENABLE_TOOL_SEARCH: "true" } });
  let err = ""; child.stderr.on("data", (c) => { err += c; }); child.stdout.on("data", (c) => { err += c; });
  child.stdin.on("error", () => {}); child.stdin.write(JSON.stringify(d.prompt) + "\n");
  const r = await Promise.race([got, wait(40_000).then(() => null)]); sink = null; child.kill("SIGKILL");
  if (!r) throw new Error(`no request: ${err.slice(-1500)}`); return r;
};
const CASES = ONLY ? ALL.filter(([l]) => ONLY.includes(l)) : ALL;
try {
  const bots: any = {};
  for (const [k, n] of [["plain", "Lia"], ["other", "Otto"]]) bots[k!] = (await runControlDmz(["new-bot", "--name", n!], { env })).bot;
  // A Chief's tools are the person's DmzBot's (ADR 0033).
  bots.chief = ((await api("GET", "/api/bots")) as any).bots.find((b: any) => b.defaultBot);
  const chat = async (bot: any) => { const t = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "bench" })) as any; return t; };
  const reset = { toolsOff: [], capabilityProfile: null, memoryEnabled: true, toolScope: null, browser: true, computer: null };
  if (!process.env.SKIP_CLAUDE) for (const [label, chief, patch] of CASES) {
    const bot = chief ? bots.chief : bots.plain;
    await api("PATCH", `/api/bots/${bot.id}`, { ...reset, ...patch });
    const t = await chat(bot), task = t.task ?? t; const threadId = task.threadId;
    rmSync(f.fixtureDumpPath, { force: true });
    await runControlDmz(["send", "--bot", bot.id, "--task", threadId, "--text", "bom dia"], { env });
    let d: any; for (let i = 0; i < 150 && !d; i++) { await wait(100); if (existsSync(f.fixtureDumpPath)) try { d = JSON.parse(readFileSync(f.fixtureDumpPath, "utf8")); } catch {} }
    const user = JSON.stringify(d.prompt), row: any = { label, stable: B(d.systemPromptFile), volatile: B(user) };
    const ids = [f.info.dataDir, ...Object.values(bots).map((b: any) => b.id), d.mcpConfig.mcpServers.agents.env.DMZ_THREAD_ID];
    row.text = ids.reduce((s, id, i) => s.split(id).join(`<${i}>`), `${d.systemPromptFile}\n=====\n${user}`);
    if (!textOnly) { const { body, j } = await claudeBody(d); row.claude = B(body); row.claudeTools = j.tools.length; row.claudeToolBytes = B(JSON.stringify(j.tools)); row.claudeSystem = B(JSON.stringify(j.system)); }
    await api("POST", `/api/threads/${d.mcpConfig.mcpServers.agents.env.DMZ_THREAD_ID}/interrupt`, {}).catch(() => runControlDmz(["interrupt", "--bot", bot.id, "--task", threadId], { env }).catch((e: any) => console.log("interrupt", e.message)));
    await wait(500); rows.push(row); console.log(JSON.stringify({ ...row, text: undefined }));
  }
  if (!textOnly && !process.env.SKIP_COMPAT) {
    await api("PUT", "/api/config", { openaiCompat: { url: `${origin}/v1`, key: "synthetic", model: "m1" } });
    for (const bridge of [true, false]) for (const [label, chief, patch] of CASES) {
      const bot = chief ? bots.chief : bots.plain;
      await api("PATCH", `/api/bots/${bot.id}`, { ...reset, ...patch, ...(bridge ? {} : { toolScope: {} }) });
      const t = await chat(bot), task = t.task ?? t, threadId = task.threadId;
      await runControlDmz(["set-model", "--bot", bot.id, "--task", threadId, "--instance", "openaiCompat", "--model", "m1"], { env });
      const got = new Promise<any>((resolve) => { sink = (path, body) => { if (path.includes("/chat/completions")) { const j = JSON.parse(body); if (j.tools?.length) resolve({ body, j }); } }; });
      await runControlDmz(["send", "--bot", bot.id, "--task", threadId, "--text", "bom dia"], { env });
      const r = await Promise.race([got, wait(40_000).then(() => null)]); sink = null;
      const row = r ? { label, engine: bridge ? "compat, bridge" : "compat, no bridge", total: B(r.body), tools: r.j.tools.length, toolBytes: B(JSON.stringify(r.j.tools)) } : { label, bridge, error: "no request" };
      rows.push(row); console.log(JSON.stringify(row)); await wait(700);
    }
  }
} finally { await f.close(); stub.close(); writeFileSync(out, JSON.stringify(rows)); }
