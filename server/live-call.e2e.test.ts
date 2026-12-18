// POSIX-gated: the fakes are shebang scripts.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIVE_COPY } from "../shared/live-approval.ts";
import type { LiveCallState } from "../shared/wire.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { startFakeOpenAiLive, type FakeOpenAiLive } from "./testing/fake-openai-live.ts";
import { freePortBlock } from "./testing/ports.ts";
import { openSse } from "./testing/sse.ts";
import { fixtureFetch, serverModeEnvironment } from "./testing/fixture-fetch.ts";
import { seedOwner, type FixtureOwner } from "./testing/server-fixture.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const FAKE_CLAUDE = join(SERVER_DIR, "testing", "fake-claude-cli.ts");
const FAKE_ACP = join(SERVER_DIR, "testing", "fake-acp-cli.ts");
const FAKE_CODEX = join(SERVER_DIR, "testing", "fake-codex-app-server.ts");
const LIVE_KEY = "sk-fake-e2e";
const SDP = "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n";
const posixOnly = describe.skipIf(process.platform === "win32");

function liveCalls({ serverMode }: { serverMode: boolean }) {
  // Each case runs in server mode unless it says why it still needs the local one.
  const server = it.runIf(serverMode);
  const local = it.runIf(!serverMode);
  let child: ChildProcess;
  let home = "";
  let base = "";
  let output = "";
  let owner: FixtureOwner | undefined;
  /** in server mode every request is the owner's, through the reverse proxy */
  const web = (url: string, init: RequestInit = {}) => (owner ? fixtureFetch(url, init, owner.auth) : fetch(url, init));
  let live: FakeOpenAiLive;
  let fish: Server;
  const fishRequests: { path?: string; key?: string; agent?: string }[] = [];
  /** while missing, the `steer` engine holds its turn open after its tool result */
  let steerGate = "";
  /** the fake claude's one-shot replies, by a marker in the prompt */
  let titleRoutes = "";
  /** while present, the `codexQueue` engine refuses a live steer */
  let queueSteerGate = "";

  const serverOutput = () => output;
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> => {
    const res = await web(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const createBot = async (instanceId = "claude", model = "claude-fake"): Promise<{ id: string; threadId: string; name: string }> => {
    const { bot } = (await post("/api/bots", {})).body as { bot: { id: string; threadId: string; name: string } };
    const res = await web(`${base}/api/bots/${bot.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      // On Ask: the calls read cards aloud, and the Slack-style relay expects Ask.
      body: JSON.stringify({ modelSelection: { instanceId, model }, approvalMode: "ask" }),
    });
    expect(res.status).toBe(200);
    return bot;
  };
  const isBusy = async (botId: string): Promise<boolean> => {
    const { bots } = (await (await web(`${base}/api/bots`)).json()) as { bots: Array<{ id: string; busy?: boolean }> };
    return bots.find((bot) => bot.id === botId)?.busy === true;
  };
  const spokenTurnsLogged = () => serverOutput().split("text=(spoken)").length - 1;
  const startCall = async (botId: string, client: LiveCallState["client"] = "desktop") => {
    const before = live.sessions.length;
    const started = await post("/api/live/session", { botId, sdp: SDP, client });
    expect(started.status).toBe(201);
    const { call } = started.body as { call: LiveCallState };
    const session = live.sessions[before];
    expect(session).toBeDefined();
    return { started, call, session };
  };

  beforeAll(async () => {
    chmodSync(FAKE_CLAUDE, 0o755);
    chmodSync(FAKE_ACP, 0o755);
    chmodSync(FAKE_CODEX, 0o755);
    live = await startFakeOpenAiLive();
    fish = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const json = Buffer.concat(chunks).toString();
      fishRequests.push({ path: req.url, key: req.headers.authorization, agent: json ? JSON.parse(json).agent_id : undefined });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ session_id: "fish-session", transport: "livekit", token: "fixture-token", livekit_url: "wss://fish.invalid" }));
    });
    await new Promise<void>((resolve) => fish.listen(0, "127.0.0.1", resolve));
    const fishAddress = fish.address();
    if (!fishAddress || typeof fishAddress === "string") throw new Error("Fish fixture did not open a TCP port");
    home = mkdtempSync(join(tmpdir(), "dmz-live-call-"));
    mkdirSync(join(home, ".dmzbot"), { recursive: true });
    steerGate = join(home, "steer.gate");
    titleRoutes = join(home, "title-routes.json");
    writeFileSync(titleRoutes, JSON.stringify({ "Requests:\nwhat is six times seven": "Times table question" }));
    queueSteerGate = join(home, "queue-steer.gate");
    writeFileSync(
      join(home, ".dmzbot", "config.json"),
      JSON.stringify({
        instances: {
          claude: {
            driver: "claudeAgent",
            environment: { FAKE_CLAUDE_REPLIES: JSON.stringify(["Six times seven is 42."]), FAKE_CLAUDE_TEXT_ROUTES: titleRoutes },
            config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" },
          },
          // pauses after its tool result until steerGate exists, so a request spoken then is steered into the running turn
          steer: {
            driver: "claudeAgent",
            environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: steerGate },
            config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" },
          },
          // cannot steer and never finishes: a request made while it works waits in the queue
          acp: { driver: "customAcp", environment: { FAKE_ACP_MODELS: "fake-model", FAKE_ACP_MODE: "hang" }, config: { cli: FAKE_ACP, fullAuto: true } },
          // parks its turn on a question and can steer, but refuses while queueSteerGate exists
          codexQueue: {
            driver: "codex",
            environment: { FAKE_CODEX_MODE: "question", FAKE_CODEX_ASK_HOLD: "1", FAKE_CODEX_STEER_ERROR_FILE: queueSteerGate },
            config: { cli: FAKE_CODEX },
          },
          // every turn asks permission to run a command
          asks: { driver: "customAcp", environment: { FAKE_ACP_MODELS: "fake-model", FAKE_ACP_MODE: "permission" }, config: { cli: FAKE_ACP, fullAuto: false } },
          questions: { driver: "customAcp", environment: { FAKE_ACP_MODELS: "fake-model", FAKE_ACP_MODE: "question" }, config: { cli: FAKE_ACP, fullAuto: false } },
        },
      }),
    );
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: join(SERVER_DIR, ".."),
      env: {
        ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
        HOME: home,
        USERPROFILE: home,
        DMZ_PORT: String(port),
        DMZ_WEBHOOK_PORT: String(port + 1),
        DMZ_OPENAI_LIVE_URL: live.url,
        DMZ_OPENAI_LIVE_KEY: LIVE_KEY,
        DMZ_FISH_LIVE_URL: `http://127.0.0.1:${fishAddress.port}`,
        DMZ_FISH_AUDIO_API_KEY: "fixture-fish-key",
        ...(serverMode ? { ...serverModeEnvironment(process.env), DMZ_MODE: "server" } : {}),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", (chunk) => (output += chunk));
    child.stderr!.on("data", (chunk) => (output += chunk));
    // Generous: a loaded machine can take most of a minute to boot the harness.
    const deadline = Date.now() + 90_000;
    for (;;) {
      try {
        if ((await fetch(`${base}/api/health`)).ok) break;
      } catch {
      }
      if (Date.now() > deadline) throw new Error(`server never came up. output:\n${output}`);
      if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}. output:\n${output}`);
      await new Promise((r) => setTimeout(r, 150));
    }
    if (serverMode) owner = seedOwner(join(home, ".dmzbot"), base);
  }, 120_000);

  afterAll(async () => {
    await waitForExit(child, { signal: "SIGTERM" });
    await live?.stop();
    if (fish) await new Promise<void>((resolve) => fish.close(() => resolve()));
    if (home) await removeTempDir(home);
  });

  server("uses the selected Fish agent on web and a different bot's GPT-Live preset on a native call", async () => {
    const fishBot = await createBot();
    const openAiBot = await createBot();
    const patchBot = (botId: string, patch: unknown) => web(`${base}/api/bots/${botId}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch),
    });
    const patchWorkspace = (provider: string) => web(`${base}/api/live/settings`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider }),
    });
    try {
      expect((await patchBot(fishBot.id, { liveOverride: { provider: "fish", fishAgentId: "agent_selected", key: "untrusted" } })).status).toBe(400);
      const saved = await patchBot(fishBot.id, { liveOverride: { provider: "fish", fishAgentId: "agent_selected" } });
      expect(saved.status).toBe(200);
      expect(await saved.json()).toMatchObject({ bot: { liveOverride: { provider: "fish", fishAgentId: "agent_selected" } } });
      expect((await patchWorkspace("gemini")).status).toBe(200);
      const denied = await post("/api/live/session", { botId: fishBot.id, client: "android", sdp: SDP });
      expect(denied.status).toBe(400);
      const started = await post("/api/live/session", { botId: fishBot.id, client: "web" });
      expect(started).toMatchObject({ status: 201, body: { transport: { type: "fish" } } });
      expect(fishRequests).toEqual([{ path: "/v1/agent/sessions", key: "Bearer fixture-fish-key", agent: "agent_selected" }]);
      const { call: fishCall, transport } = started.body as { call: LiveCallState; transport: { relayToken: string; session: { session_id: string } } };
      await post("/api/live/relay", { token: transport.relayToken, sessionId: transport.session.session_id, events: [{ type: "connected" }] });
      expect((await post("/api/live/call/end", { callId: fishCall.callId })).status).toBe(200);

      expect((await patchBot(openAiBot.id, { liveOverride: { provider: "openai" }, liveVoice: "cedar" })).status).toBe(200);
      const { call, session } = await startCall(openAiBot.id, "android");
      expect(session.body).toMatchObject({ session: { audio: { output: { voice: "cedar" } } } });
      await live.waitForAttach(session.id);
      expect((await post("/api/live/call/end", { callId: call.callId })).status).toBe(200);
      expect((await patchBot(openAiBot.id, { liveOverride: null })).status).toBe(200);
      expect((await post("/api/live/session", { botId: openAiBot.id, client: "android", sdp: SDP })).status).toBe(400);
    } finally {
      const { call } = await (await web(`${base}/api/live/call`)).json() as { call: LiveCallState | null };
      if (call) await post("/api/live/call/end", { callId: call.callId });
      await patchWorkspace("openai");
    }
  }, 40_000);

  server("runs a spoken request through the bot and speaks the answer", async () => {
    const bot = await createBot();
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    try {
      const { started, call, session } = await startCall(bot.id);
      expect(JSON.stringify(started.body)).not.toContain(LIVE_KEY);
      expect(call).toMatchObject({ botId: bot.id, threadId: bot.threadId, client: "desktop" });
      expect(session.body).toMatchObject({ session: { client: { data_channel: { allowed_client_events: ["session.close"] } } } });
      expect((session.body.session as { instructions: string }).instructions).toContain("runs in DmzBot on the user's own computer.");
      await live.waitForAttach(session.id);
      await sse.until((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "live");

      live.emit(session.id, { type: "session.input_transcript.delta", delta: "what is six times seven", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_1", target: "client", type: "delegation" } });

      const asked = await sse.until(
        (frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.role === "user" && frame.message?.via === "call",
      );
      expect(asked.message.text).toBe("what is six times seven");
      expect(asked.message.callId).toBe(call.callId);
      const spoken = await live.waitForCommand(session.id, (c) => c.type === "session.commentary.append" && String(c.content).includes("42"), 20_000);
      expect(spoken.delegation_id).toBe("del_1");

      const ended = await post("/api/live/call/end", { callId: call.callId });
      expect(ended).toMatchObject({ status: 200, body: { call: { status: "ended", endReason: "hung-up" } } });
      expect(session.commands.some((c) => c.type === "session.close")).toBe(true);
      await sse.until((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "ended");
      const row = await sse.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.kind === "call");
      expect(row.message).toMatchObject({
        role: "bot",
        text: `Call with ${bot.name} · 0:42`,
        call: { callId: call.callId, botId: bot.id, client: "desktop", startedAt: call.startedAt, seconds: 42, endReason: "hung-up" },
      });
      expect(row.message.call.endedAt).toBeGreaterThanOrEqual(call.startedAt);
      expect(JSON.stringify(row.message)).not.toMatch(/six times seven/i);
      const { messages } = (await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Array<{ kind: string; call?: { callId: string } }> };
      expect(messages.filter((message) => message.kind === "call" && message.call?.callId === call.callId)).toHaveLength(1);
      // The pipe can deliver the summary line a moment after the HTTP answer.
      await expect.poll(serverOutput, { timeout: 5_000 }).toMatch(/\[live\] call ended bot=\S+ .*client=desktop .*end=hung-up/);
      expect(serverOutput()).toContain("text=(spoken)");
      expect(serverOutput()).not.toMatch(/six times seven/i);
      expect(serverOutput()).not.toContain(LIVE_KEY);
      expect(JSON.stringify(sse.frames)).not.toContain(LIVE_KEY);
    } finally {
      sse.close();
    }
  }, 40_000);

  server("keeps the opted-in OpenAI session through standby while the bot replies", async () => {
    rmSync(steerGate, { force: true });
    const bot = await createBot("steer", "claude-fake");
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    let callId = "";
    try {
      const saved = await web(`${base}/api/live/settings`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ standby: true, standbyIdleSeconds: 10 }),
      });
      expect(saved.status).toBe(200);
      expect(await saved.json()).toMatchObject({ live: { standby: true, standbyIdleSeconds: 10 } });
      expect(await (await web(`${base}/api/config`)).json()).toMatchObject({ live: { standby: true, standbyIdleSeconds: 10 } });

      const before = live.sessions.length;
      const { call, session } = await startCall(bot.id);
      callId = call.callId;
      expect(session.body.session).toMatchObject({ wake_policy: { type: "speech" }, idle_timeout_s: 10 });
      expect(live.sessions).toHaveLength(before + 1);
      await live.waitForAttach(session.id);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "check the standby report", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_standby", target: "client", type: "delegation" } });
      const asked = await sse.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.role === "user" && frame.message?.via === "call");
      expect(asked.message.text).toBe("check the standby report");
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(true);

      live.emit(session.id, { type: "session.paused" });
      expect(session.paused).toBe(true);
      expect(session.closed).toBe(false);
      expect(await (await web(`${base}/api/live/call`)).json()).toMatchObject({ call: { callId, status: "live" } });
      expect(live.sessions).toHaveLength(before + 1);

      writeFileSync(steerGate, "finish");
      const spoken = await live.waitForCommand(session.id, (command) => command.type === "session.commentary.append" && command.delegation_id === "del_standby", 20_000);
      expect(spoken.content).toContain("check the standby report");
      expect(await (await web(`${base}/api/live/call`)).json()).toMatchObject({ call: { callId, status: "live" } });
      expect(session.closed).toBe(false);
      expect(live.sessions).toHaveLength(before + 1);

      live.emit(session.id, { type: "session.resumed" });
      expect(session.paused).toBe(false);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "continue after standby", start_ms: 2_000, end_ms: 2_800 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 2_850, delegation: { id: "del_resumed", target: "client", type: "delegation" } });
      await sse.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.role === "user" && frame.message?.text === "continue after standby");
      await live.waitForCommand(session.id, (command) => command.type === "session.commentary.append" && command.delegation_id === "del_resumed", 20_000);
      expect(await (await web(`${base}/api/live/call`)).json()).toMatchObject({ call: { callId, status: "live" } });
      expect(live.sessions).toHaveLength(before + 1);
    } finally {
      writeFileSync(steerGate, "finish");
      if (callId) await post("/api/live/call/end", { callId });
      await post(`/api/bots/${bot.id}/interrupt`, {});
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
      await web(`${base}/api/live/settings`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ standby: false }),
      });
      sse.close();
    }
  }, 60_000);

  server("answers 409 with the running call to a second client", async () => {
    const bot = await createBot();
    const { call, session } = await startCall(bot.id, "web");
    await live.waitForAttach(session.id);

    const second = await post("/api/live/session", { botId: bot.id, sdp: SDP, client: "ios" });
    expect(second.status).toBe(409);
    expect((second.body as { activeCall: LiveCallState }).activeCall).toMatchObject({ callId: call.callId, client: "web" });
    expect(live.sessions.at(-1)).toBe(session);

    const ended = await post("/api/live/call/end", { callId: call.callId });
    expect(ended).toMatchObject({ status: 200, body: { call: { callId: call.callId, status: "ended" } } });
  }, 40_000);

  server("queues a spoken request while the bot is busy, and the drained turn still keeps the words out of the log", async () => {
    const bot = await createBot("acp", "fake-model");
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    try {
      expect((await post(`/api/bots/${bot.id}/messages`, { text: "first" })).status).toBe(202);
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(true);
      const { call, session } = await startCall(bot.id);
      await live.waitForAttach(session.id);

      live.emit(session.id, { type: "session.input_transcript.delta", delta: "spell the word banana", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_q", target: "client", type: "delegation" } });
      await sse.until(
        (frame) => frame.kind === "bot.queued" && (frame.queues?.[bot.threadId] ?? []).some((item: { text?: string }) => item.text === "spell the word banana"),
        20_000,
      );

      const logged = spokenTurnsLogged();
      await post(`/api/bots/${bot.id}/interrupt`, {});
      const drained = await sse.until(
        (frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.text === "spell the word banana",
        20_000,
      );
      expect(drained.message).toMatchObject({ role: "user", via: "call", callId: call.callId });
      await expect.poll(spokenTurnsLogged, { timeout: 10_000 }).toBeGreaterThan(logged);
      expect(serverOutput()).not.toMatch(/banana/i);

      await post(`/api/bots/${bot.id}/interrupt`, {});
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
      expect(await post("/api/live/call/end", { callId: call.callId })).toMatchObject({ status: 200 });
    } finally {
      sse.close();
    }
  }, 60_000);

  server("stops waiting for a queued spoken request once it is cancelled in the chat", async () => {
    const bot = await createBot("acp", "fake-model");
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    try {
      const { call, session } = await startCall(bot.id);
      await live.waitForAttach(session.id);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "check the build", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_a", target: "client", type: "delegation" } });
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(true);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "and the tests", start_ms: 2_000, end_ms: 2_800 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 2_850, delegation: { id: "del_b", target: "client", type: "delegation" } });
      const waiting = await sse.until(
        (frame) => frame.kind === "bot.queued" && (frame.queues?.[bot.threadId] ?? []).some((item: { text?: string }) => item.text === "and the tests"),
        20_000,
      );
      const { queueId } = (waiting.queues[bot.threadId] as Array<{ queueId: string; text: string }>).find((item) => item.text === "and the tests")!;

      const cancelled = await web(`${base}/api/bots/${bot.id}/queue/${queueId}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ threadId: bot.threadId }),
      });
      expect(cancelled.status).toBe(200);
      await post(`/api/bots/${bot.id}/interrupt`, {});
      await live.waitForCommand(session.id, (c) => c.type === "session.commentary.append" && c.content === LIVE_COPY.noAnswer, 20_000);
      expect(await post("/api/live/call/end", { callId: call.callId })).toMatchObject({ status: 200 });
    } finally {
      sse.close();
    }
  }, 60_000);

  server("steers a request spoken while the bot works into its turn, with the call's id", async () => {
    rmSync(steerGate, { force: true });
    const bot = await createBot("steer", "claude-fake");
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    let callId = "";
    try {
      const { call, session } = await startCall(bot.id);
      callId = call.callId;
      await live.waitForAttach(session.id);
      expect((await post(`/api/bots/${bot.id}/messages`, { text: "start the report" })).status).toBe(202);
      await sse.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.kind === "activity", 20_000);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "and add the totals", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_steer", target: "client", type: "delegation" } });
      const steered = await sse.until(
        (frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.role === "user" && frame.message?.steered === true,
        20_000,
      );
      expect(steered.message).toMatchObject({ text: "and add the totals", via: "call", callId: call.callId });
    } finally {
      writeFileSync(steerGate, "finish");
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
      if (callId) await post("/api/live/call/end", { callId });
      sse.close();
    }
  }, 60_000);

  server("keeps the call's id on a queued spoken request that is steered from the queue", async () => {
    writeFileSync(queueSteerGate, "refuse live steers until this test clears the gate");
    const { instances } = (await (await web(`${base}/api/instances`)).json()) as { instances: Array<{ instanceId: string; models: { default: string } }> };
    const bot = await createBot("codexQueue", instances.find((instance) => instance.instanceId === "codexQueue")!.models.default);
    type Line = { id: string; role: string; text?: string; steered?: boolean; via?: string; callId?: string; card?: { requestId?: string } };
    const lines = async (): Promise<Line[]> => ((await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Line[] }).messages;
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    let callId = "";
    try {
      expect((await post(`/api/bots/${bot.id}/messages`, { text: "first gated turn" })).status).toBe(202);
      await expect.poll(async () => (await lines()).some((line) => line.card?.requestId), { timeout: 20_000 }).toBe(true);
      const { call, session } = await startCall(bot.id);
      callId = call.callId;
      await live.waitForAttach(session.id);

      live.emit(session.id, { type: "session.input_transcript.delta", delta: "steer these queued words", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_queue_steer", target: "client", type: "delegation" } });
      const waiting = await sse.until(
        (frame) => frame.kind === "bot.queued" && (frame.queues?.[bot.threadId] ?? []).some((item: { text?: string }) => item.text === "steer these queued words"),
        20_000,
      );
      const { queueId } = (waiting.queues[bot.threadId] as Array<{ queueId: string; text: string }>).find((item) => item.text === "steer these queued words")!;
      expect((await lines()).some((line) => line.text === "steer these queued words")).toBe(false);

      rmSync(queueSteerGate, { force: true });
      const steered = await post(`/api/bots/${bot.id}/queue/${queueId}/steer`, { threadId: bot.threadId });
      expect(steered).toMatchObject({ status: 200, body: { ok: true, steered: true, queueIds: [queueId] } });
      const line = { text: "steer these queued words", steered: true, via: "call", callId: call.callId };
      expect((steered.body as { messages: unknown[] }).messages).toEqual([expect.objectContaining(line)]);
      expect((await lines()).find((m) => m.text === "steer these queued words")).toMatchObject(line);
    } finally {
      await post(`/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
      if (callId) await post("/api/live/call/end", { callId });
      sse.close();
    }
  }, 60_000);

  server("ends a phone's call, and refuses it another, once the companion says it was unpaired", async () => {
    const bot = await createBot();
    const phone = { "x-dmzbot-companion": "1", "x-dmzbot-companion-device": "phone-e2e" };
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    try {
      const before = live.sessions.length;
      const started = await post("/api/live/session", { botId: bot.id, sdp: SDP, client: "ios" }, phone);
      expect(started.status).toBe(201);
      const { call } = started.body as { call: LiveCallState };
      const session = live.sessions[before];
      await live.waitForAttach(session.id);
      await sse.until((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "live");

      expect(await post("/api/live/device-revoked", {}, { ...phone, "x-dmzbot-companion-device": "phone-other" }))
        .toEqual({ status: 200, body: { call: null } });
      expect(await post("/api/live/device-revoked", {}, phone)).toMatchObject({ status: 200, body: { call: { callId: call.callId } } });
      await live.waitForCommand(session.id, (c) => c.type === "session.close", 5_000);
      const ended = await sse.until(
        (frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "ended",
        10_000,
      );
      expect(ended.call).toMatchObject({ endReason: "signed-out", error: LIVE_COPY.unpaired });
      const again = await post("/api/live/session", { botId: bot.id, sdp: SDP, client: "ios" }, phone);
      expect(again.status).toBe(401);
      await expect.poll(serverOutput, { timeout: 5_000 }).toMatch(/\[live\] call ended .*client=ios .*end=signed-out/);
    } finally {
      sse.close();
    }
  }, 40_000);

  // The local case after this one relays a Slack worker's line through messages/guarded and asserts it is never read back
  // as the caller's own. Server mode turns that route off (server/identity/route-permissions.ts:428-430, 404 asserted in
  // identity/server-mode.e2e), and nothing else sets `relayed`; what a person still sees is a line typed in the call's chat.
  server("reads a line typed into the call's chat out to the call, and stores it as the person's own", async () => {
    const bot = await createBot();
    const { call, session } = await startCall(bot.id);
    type Line = { id: string; role: string; text?: string; relayed?: boolean };
    const lines = async () => ((await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Line[] }).messages;
    try {
      await live.waitForAttach(session.id);
      expect((await post(`/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "typed on the desktop", sendId: "typed-live-call-e2e-0001" })).status).toBe(202);
      await live.waitForCommand(session.id, (c) => c.type === "session.commentary.append" && String(c.content).includes("typed on the desktop"), 20_000);
      const said = session.commands.filter((c) => c.type === "session.commentary.append").map((c) => String(c.content));
      expect(said).toHaveLength(1);
      expect((await lines()).find((m) => m.text === "typed on the desktop")).toMatchObject({ role: "user" });
      expect((await lines()).find((m) => m.text === "typed on the desktop")?.relayed).toBeUndefined();
    } finally {
      await post("/api/live/call/end", { callId: call.callId });
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
    }
  }, 60_000);

  // rota guarded off no servidor; sem prova (b) fora dela; mudança 2026-12-18-07.
  // Local only: the relay sends through messages/guarded, which server mode turns off by design (server/identity/route-permissions.ts).
  local("never reads back a line a worker relayed into the call's chat as the caller's own", async () => {
    const bot = await createBot();
    const { call, session } = await startCall(bot.id);
    type Line = { id: string; role: string; text?: string; relayed?: boolean; requestMessageId?: string; turnTerminal?: boolean };
    const lines = async () => ((await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Line[] }).messages;
    try {
      await live.waitForAttach(session.id);
      const page = (await (await web(`${base}/api/threads/${bot.threadId}/messages?limit=0`)).json()) as { activeLeafId?: string | null };
      const relayed = await post(`/api/bots/${bot.id}/messages/guarded`, {
        threadId: bot.threadId, sendId: "slackjob_live_call_relay_1", text: "relayed from Slack",
        expectedActiveLeafId: page.activeLeafId ?? null, onBehalfOf: { email: "ada@example.test", name: "Ada" },
      });
      expect(relayed.status, JSON.stringify(relayed.body)).toBe(202);
      const relayedId = (relayed.body as { message: { id: string } }).message.id;
      await expect.poll(async () => (await lines()).some((m) => m.requestMessageId === relayedId && m.turnTerminal), { timeout: 20_000 }).toBe(true);
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);

      expect((await post(`/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "typed on the desktop", sendId: "typed-live-call-e2e-0001" })).status).toBe(202);
      await live.waitForCommand(session.id, (c) => c.type === "session.commentary.append" && String(c.content).includes("typed on the desktop"), 20_000);
      const said = session.commands.filter((c) => c.type === "session.commentary.append").map((c) => String(c.content));
      expect(said).toHaveLength(1);
      expect(said[0]).not.toContain("relayed from Slack");

      const stored = await lines();
      expect(stored.find((m) => m.id === relayedId)).toMatchObject({ role: "user", relayed: true });
      expect(stored.find((m) => m.text === "typed on the desktop")?.relayed).toBeUndefined();
    } finally {
      await post("/api/live/call/end", { callId: call.callId });
    }
  }, 60_000);

  server("approves a card by voice and marks it as decided on the call", async () => {
    const bot = await createBot("asks", "fake-model");
    const { call, session } = await startCall(bot.id);
    try {
      await live.waitForAttach(session.id);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "run the check", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_p", target: "client", type: "delegation" } });
      await live.waitForCommand(session.id, (c) => c.type === "session.instructions.append" && String(c.content).includes("May I?"), 20_000);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "yes", start_ms: 5_000, end_ms: 5_300 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 5_400, delegation: { id: "del_y", target: "client", type: "delegation" } });
      type Card = { requestId?: string; answered?: string; answeredBy?: unknown };
      const approved = async () => {
        const { messages } = (await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Array<{ card?: Card }> };
        return messages.find((m) => m.card?.requestId && m.card.answered === "allow")?.card;
      };
      await expect.poll(approved, { timeout: 20_000 }).toMatchObject({ answeredBy: { kind: "session", via: "call" } });
      const requestId = (await approved())!.requestId;
      const decision = async () => ((await (await web(`${base}/api/decisions`)).json()) as { decisions: Array<{ requestId?: string; decision: string; via?: string }> })
        .decisions.find((row) => row.requestId === requestId && row.decision === "user-approved");
      await expect.poll(decision, { timeout: 10_000 }).toMatchObject({ via: "call" });
    } finally {
      await post("/api/live/call/end", { callId: call.callId });
    }
  }, 60_000);

  server("reports a rejected question answer honestly and can retry it after the provider settles", async () => {
    const bot = await createBot("questions", "fake-model");
    const { call, session } = await startCall(bot.id);
    try {
      await live.waitForAttach(session.id);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "ask me which color", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_question", target: "client" } });
      await live.waitForCommand(session.id, (c) => c.type === "session.instructions.append" && String(c.content).includes("Which color"), 20_000);
      type Line = { id: string; role: string; replyToId?: string; via?: string; callId?: string; card?: { requestId?: string; answered?: string; answeredText?: string; answeredBy?: unknown } };
      const lines = async (): Promise<Line[]> => ((await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Line[] }).messages;
      const original = (await lines()).find((m) => m.card?.requestId)!;
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "Purple", start_ms: 5_000, end_ms: 5_300 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 5_400, delegation: { id: "del_rejected", target: "client" } });
      await live.waitForCommand(session.id, (c) => c.type === "session.commentary.append" && String(c.content).includes("could not be saved"), 5_000);
      expect((await lines()).find((m) => m.id === original.id)?.card).not.toHaveProperty("answeredText");
      expect(session.commands.some((c) => c.type === "session.thinking.append" && c.content === LIVE_COPY.answerPassed)).toBe(false);
      await expect.poll(() => isBusy(bot.id), { timeout: 5_000 }).toBe(false);

      live.emit(session.id, { type: "session.input_transcript.delta", delta: "Blue", start_ms: 8_000, end_ms: 8_300 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 8_400, delegation: { id: "del_retry", target: "client" } });
      await expect.poll(async () => (await lines()).find((m) => m.id === original.id)?.card, { timeout: 10_000 }).toMatchObject({ answered: "answer", answeredText: "Blue", answeredBy: { kind: "session", via: "call" } });
      expect((await lines()).find((m) => m.role === "user" && m.replyToId === original.id)).toMatchObject({ via: "call", callId: call.callId });
      expect(serverOutput()).not.toContain("text=Blue");
    } finally {
      await post("/api/bots/" + bot.id + "/interrupt", { threadId: bot.threadId });
      await post("/api/live/call/end", { callId: call.callId });
    }
  }, 40_000);

  server("delivers a spoken answer to a persistent question after its turn is stopped", async () => {
    const bot = await createBot("questions", "fake-model");
    const { call, session } = await startCall(bot.id);
    try {
      await live.waitForAttach(session.id);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "ask me which color", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_stopped_question", target: "client" } });
      await live.waitForCommand(session.id, (c) => c.type === "session.instructions.append" && String(c.content).includes("Which color"), 20_000);
      type Line = { id: string; role: string; replyToId?: string; via?: string; callId?: string; card?: { requestId?: string; answered?: string; answeredText?: string; answeredBy?: unknown } };
      const lines = async (): Promise<Line[]> => ((await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Line[] }).messages;
      const original = (await lines()).find((m) => m.card?.requestId)!;
      expect((await post(`/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId })).status).toBe(200);
      // Stop ends the turn; a loaded CI runner can take longer than a few seconds to wind the fake engine down.
      await expect.poll(() => isBusy(bot.id), { timeout: 15_000 }).toBe(false);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "Green", start_ms: 5_000, end_ms: 5_300 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 5_400, delegation: { id: "del_late", target: "client" } });
      await expect.poll(async () => (await lines()).find((m) => m.id === original.id)?.card, { timeout: 5_000 }).toMatchObject({ answered: "answer", answeredText: "Green", answeredBy: { kind: "session", via: "call" } });
      expect((await lines()).find((m) => m.role === "user" && m.replyToId === original.id)).toMatchObject({ via: "call", callId: call.callId });
      expect(serverOutput()).not.toContain("text=Green");
    } finally {
      await post(`/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
      await post("/api/live/call/end", { callId: call.callId });
    }
  }, 60_000);

  server("ends the call and tells clients when the sideband drops", async () => {
    const bot = await createBot();
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    try {
      const { call, session } = await startCall(bot.id);
      await live.waitForAttach(session.id);
      await sse.until((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "live");

      live.dropSideband(session.id);

      const ended = await sse.until(
        (frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "ended",
      );
      expect(ended).toMatchObject({ botId: bot.id, threadId: bot.threadId, call: { endReason: "sideband-lost" } });
      const row = await sse.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.kind === "call");
      expect(row.message.call).toMatchObject({ callId: call.callId, endReason: "sideband-lost" });
      const current = await (await web(`${base}/api/live/call`)).json();
      expect(current).toEqual({ call: null });
      await expect.poll(serverOutput, { timeout: 5_000 }).toContain("end=sideband-lost");
    } finally {
      sse.close();
    }
  }, 40_000);

  server("leaves no row for a call that never went live", async () => {
    const bot = await createBot();
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    let callId = "";
    try {
      // 404, not 401: Node's WebSocket retries a refused 401 upgrade, and the retry is accepted.
      live.refuseNextAttach(404);
      const { call } = await startCall(bot.id);
      callId = call.callId;
      await sse.until((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "ended", 20_000);
      expect(sse.frames.some((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "live")).toBe(false);
      const { messages } = (await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Array<{ kind: string }> };
      expect(messages.some((message) => message.kind === "call")).toBe(false);
    } finally {
      if (callId) await post("/api/live/call/end", { callId });
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
      sse.close();
    }
  }, 40_000);

  // The first call's missing title is checked only after the second's title arrives: an event, not a clock.
  server("names a call from what was asked on it", async () => {
    const named = await createBot();
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    let callId = "";
    try {
      const { call, session } = await startCall(named.id);
      callId = call.callId;
      await live.waitForAttach(session.id);
      live.emit(session.id, { type: "session.input_transcript.delta", delta: "what is six times seven", start_ms: 100, end_ms: 900 });
      live.emit(session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: `del_${named.id}`, target: "client", type: "delegation" } });
      await live.waitForCommand(session.id, (c) => c.type === "session.commentary.append" && String(c.content).includes("42"), 20_000);
      expect(await post("/api/live/call/end", { callId })).toMatchObject({ status: 200 });
      const ended = await sse.until((frame) => frame.kind === "message" && frame.threadId === named.threadId && frame.message?.kind === "call", 10_000);
      expect(ended.message.call.title).toBeUndefined();
      const titled = await sse.until(
        (frame) => frame.kind === "message.patch" && frame.message?.id === ended.message.id && typeof frame.message?.call?.title === "string",
        15_000,
      );
      expect(titled.message.call).toMatchObject({ callId: ended.message.call.callId, title: "Times table question" });
      expect(titled.message.text).toBe(ended.message.text);
    } finally {
      if (callId) await post("/api/live/call/end", { callId });
      await expect.poll(() => isBusy(named.id), { timeout: 20_000 }).toBe(false);
      sse.close();
    }
  }, 90_000);

  server("keeps a finished call's row out of the next call's voice history", async () => {
    const bot = await createBot();
    const first = await startCall(bot.id);
    try {
      await live.waitForAttach(first.session.id);
      live.emit(first.session.id, { type: "session.input_transcript.delta", delta: "what is six times seven", start_ms: 100, end_ms: 900 });
      live.emit(first.session.id, { type: "session.delegation.created", offset_ms: 950, delegation: { id: "del_history", target: "client", type: "delegation" } });
      await live.waitForCommand(first.session.id, (c) => c.type === "session.commentary.append" && String(c.content).includes("42"), 20_000);
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
    } finally {
      await post("/api/live/call/end", { callId: first.call.callId });
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
    }
    const lines = async () => ((await (await web(`${base}/api/threads/${bot.threadId}/messages`)).json()) as { messages: Array<{ kind: string }> }).messages;
    await expect.poll(async () => (await lines()).some((message) => message.kind === "call"), { timeout: 10_000 }).toBe(true);

    const second = await startCall(bot.id);
    try {
      const history = JSON.stringify((second.session.body.session as { input?: unknown }).input ?? []);
      expect(history).toContain("what is six times seven");
      expect(history).not.toContain("Call with");
    } finally {
      await post("/api/live/call/end", { callId: second.call.callId });
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
    }
  }, 60_000);

  // Local only, finding A11: in server mode the call's "ended" frame is dropped once its bot is gone (server/bot-visibility.ts, frameForMember).
  local("leaves no row, and no error, for a call whose bot is deleted during it", async () => {
    const bot = await createBot();
    const sse = await openSse(`${base}/api/events`, {}, { as: owner?.auth });
    let callId = "";
    try {
      const { call, session } = await startCall(bot.id);
      callId = call.callId;
      await live.waitForAttach(session.id);
      await sse.until((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "live");
      expect((await web(`${base}/api/bots/${bot.id}`, { method: "DELETE" })).status).toBeLessThan(300);
      const ended = await sse.until((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "ended", 20_000);
      expect(ended.call.endReason).toBe("deleted");
      await expect.poll(serverOutput, { timeout: 5_000 }).toMatch(/\[live\] call ended bot=\S+ .*end=deleted errors=none/);
      expect(sse.frames.some((frame) => frame.kind === "message" && frame.message?.kind === "call")).toBe(false);
      expect(await (await web(`${base}/api/live/call`)).json()).toEqual({ call: null });
    } finally {
      if (callId) await post("/api/live/call/end", { callId });
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
      sse.close();
    }
  }, 40_000);
}

posixOnly("Live call e2e", () => liveCalls({ serverMode: true }));
posixOnly("Live call e2e, the case server mode cannot run yet (A11)", () => liveCalls({ serverMode: false }));

// No plan anywhere and no Live key: a phone's call starts once the person's own OpenAI key is in Settings → API keys.
posixOnly("Live calls for everyone, with the person's own OpenAI key", () => {
  const OPENAI_KEY = "sk-fake-api-keys-openai";
  const phone = { "x-dmzbot-companion": "1", "x-dmzbot-companion-device": "phone-byok" };
  let child: ChildProcess;
  let home = "";
  let base = "";
  let output = "";
  let owner: FixtureOwner;
  let live: FakeOpenAiLive;

  const request = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fixtureFetch(`${base}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, owner.auth);
    // SAFETY: test-only JSON bodies, checked field by field below.
    return { status: res.status, body: await res.json().catch(() => null) as any };
  };

  beforeAll(async () => {
    chmodSync(FAKE_CLAUDE, 0o755);
    live = await startFakeOpenAiLive();
    home = mkdtempSync(join(tmpdir(), "dmz-live-byok-"));
    const dataDir = join(home, ".dmzbot");
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, "config.json"), JSON.stringify({
      instances: {
        // Pin the fleet's other defaults so this never probes an installed CLI.
        ...Object.fromEntries(["codex", "cursor", "githubCopilot", "openaiCompat", "qwen", "hermes", "pi"].map((id) => [id, { driver: "not-a-real-driver" }])),
        claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" } },
      },
    }));
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: join(SERVER_DIR, ".."),
      env: {
        ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}),
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
        HOME: home, USERPROFILE: home, DMZ_DATA_DIR: dataDir,
        DMZ_PORT: String(port), DMZ_WEBHOOK_PORT: String(port + 1),
        DMZ_OPENAI_LIVE_URL: live.url,
        ...serverModeEnvironment(process.env), DMZ_MODE: "server",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", (chunk) => (output += chunk));
    child.stderr!.on("data", (chunk) => (output += chunk));
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}. output:\n${output}`);
      try {
        const health = (await (await fetch(`${base}/api/health`)).json()) as { pid?: number };
        if (health.pid === child.pid) break;
      } catch {
      }
      if (Date.now() > deadline) throw new Error(`server never came up. output:\n${output}`);
      await new Promise((r) => setTimeout(r, 150));
    }
    owner = seedOwner(dataDir, base);
  }, 120_000);

  afterAll(async () => {
    if (child) await waitForExit(child, { signal: "SIGTERM" });
    await live?.stop();
    if (home) await removeTempDir(home);
  });

  it("asks a phone for a key, never a plan; then calls with the OpenAI key from API keys, and a separate Live key wins", async () => {
    const created = await request("POST", "/api/bots", { name: "Ada", modelSelection: { instanceId: "claude", model: "claude-fake" } });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const botId = created.body.bot.id as string;
    const start = (client: LiveCallState["client"], headers: Record<string, string> = {}) =>
      request("POST", "/api/live/session", { botId, sdp: SDP, client }, headers);
    const hangUp = async (callId: string, session: { id: string }) => {
      await live.waitForAttach(session.id);
      expect(await request("POST", "/api/live/call/end", { callId })).toMatchObject({ status: 200, body: { call: { status: "ended" } } });
    };

    for (const [client, headers] of [["ios", phone], ["android", {}], ["desktop", {}]] as const) {
      expect(await start(client, headers), client).toEqual({
        status: 409, body: { error: "Live calls use your own OpenAI key. Add it in Settings → AI → Other services.", needsKey: true },
      });
    }
    expect(live.sessions).toHaveLength(0);

    const saved = await request("PUT", "/api/config", { openai: { key: OPENAI_KEY } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.live).toMatchObject({ configured: true, keySource: "openai" });
    const fromPhone = await start("ios", phone);
    expect(fromPhone.status, JSON.stringify(fromPhone.body)).toBe(201);
    expect(live.sessions).toHaveLength(1);
    expect(live.sessions[0]!.key).toBe(OPENAI_KEY);
    await hangUp(fromPhone.body.call.callId, live.sessions[0]!);

    const own = await request("PUT", "/api/config", { live: { key: LIVE_KEY } });
    expect(own.body.live).toMatchObject({ configured: true, keySource: "live" });
    const fromDesktop = await start("desktop");
    expect(fromDesktop.status, JSON.stringify(fromDesktop.body)).toBe(201);
    expect(live.sessions[1]!.key).toBe(LIVE_KEY);
    await hangUp(fromDesktop.body.call.callId, live.sessions[1]!);

    expect((await request("PUT", "/api/config", { live: { key: "" } })).body.live).toMatchObject({ configured: true, keySource: "openai" });
    const config = await request("GET", "/api/config");
    for (const secret of [OPENAI_KEY, LIVE_KEY]) {
      expect(JSON.stringify(config.body)).not.toContain(secret);
      expect(output).not.toContain(secret);
    }
  }, 40_000);
});
