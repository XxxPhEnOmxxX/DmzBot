// Approval levels end to end in server mode, against fake engines: what each level becomes at the engine, who answers
// a permission, and which level a turn sent by another bot runs under. Replaces scripts/smoke-approval-modes.cjs.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, verificationServerEnvironment, type VerificationServer } from "../scripts/control-dmz.ts";
import { antigravityTokenPath } from "./drivers/antigravity-acp.ts";
import { waitForExit } from "./testing/cleanup.ts";

const CAPABILITY_KEY = "approval-modes-e2e-capability";
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const claudeModel = "claude-sonnet-5";
const agyModel = "gemini-3.8-flash-high";
const codexModel = "gpt-fake-default";

describe("approval levels in server mode", () => {
  let fixture: VerificationServer;
  let server: ChildProcess | undefined;
  let dataDir = "";
  let url = "";
  const claudeDump = () => join(dataDir, "claude-argv.json");
  const agyDump = () => join(dataDir, "agy.json");
  const agyRpc = () => join(dataDir, "agy-rpc.json");
  const codexDump = () => join(dataDir, "codex.json");

  const api = async (method: string, path: string, body?: unknown) => {
    const answer = await fixture.api!(method, path, body);
    return answer;
  };
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await api(method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
    return answer.body as any;
  };
  const rawPost = async (path: string, body: unknown, headers: Record<string, string>) => {
    const { fixtureFetch } = await import("./testing/fixture-fetch.ts");
    const response = await fixtureFetch(url + path, {
      method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000),
    }, fixture.auth!);
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) as any : null };
  };
  const until = async <T>(what: string, check: () => Promise<T | false | undefined | null> | T | false | undefined | null, timeout = 30_000): Promise<T> => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const value = await check();
      if (value) return value;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  const newBot = async (name: string, instanceId: string, model: string) => {
    const created = await ok("POST", "/api/bots", { name, modelSelection: { instanceId, model } });
    return { id: created.bot.id as string, threadId: (created.bot.activeTaskId ?? created.bot.threadId) as string };
  };
  const setMode = (botId: string, threadId: string, approvalMode: string) =>
    ok("PATCH", `/api/bots/${botId}/tasks/${threadId}`, { approvalMode });
  const thread = async (botId: string, threadId: string) =>
    ((await ok("GET", "/api/bots?messages=0")).bots as any[]).find((bot) => bot.id === botId).tasks.find((task: any) => task.threadId === threadId);
  const settled = (botId: string, threadId: string, timeout = 30_000) =>
    until(`${threadId} to settle`, async () => (await thread(botId, threadId)).busy === false, timeout);
  const messages = async (threadId: string) => (await ok("GET", `/api/threads/${threadId}/messages?limit=200`)).messages as any[];
  const pendingCard = async (threadId: string) =>
    (await messages(threadId)).find((message) => message.card?.requestId && !message.card.answered && !message.card.dismissed)?.card;
  const noCardEver = async (threadId: string) =>
    expect((await messages(threadId)).filter((message) => message.card?.requestId), "no card was ever shown").toEqual([]);
  const send = async (botId: string, threadId: string, text: string) => {
    expect((await api("POST", `/api/bots/${botId}/messages`, { text, threadId })).status).toBe(202);
  };
  const decisions = async (botId: string, threadId: string) =>
    ((await ok("GET", "/api/decisions")).decisions as any[]).filter((row) => row.botId === botId && row.threadId === threadId);
  const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  // What the latest Antigravity prompt ran under, from any process of the fake.
  const lastPrompt = () => JSON.parse(readFileSync(`${agyDump()}.prompts.jsonl`, "utf8").trim().split("\n").at(-1)!);
  const clearAgyRecords = () => writeFileSync(agyRpc(), "[]");

  beforeAll(async () => {
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, []);
    ({ dataDir, url } = fixture.info);
    // Restarted with the engines below and the key the test capability needs.
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const runtime = join(dataDir, "fake-antigravity");
    mkdirSync(runtime, { recursive: true });
    for (const name of ["agy.ts", process.platform === "win32" ? "localharness_external.exe" : "localharness_external"]) {
      copyFileSync(here("./testing/fake-acp-cli.ts"), join(runtime, name));
      chmodSync(join(runtime, name), 0o755);
    }
    for (const instanceId of ["agy", "agy-question"]) {
      const token = antigravityTokenPath(instanceId, dataDir);
      mkdirSync(dirname(token), { recursive: true });
      writeFileSync(token, "{}", { mode: 0o600 });
    }
    const configPath = join(dataDir, "config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    const acp = { FAKE_ACP_AUTH_METHOD: "oauth-personal", FAKE_ACP_MODELS: "gemini-3.8-flash-high,gemini-3.8-flash-low", FAKE_ACP_MODES: "default,yolo" };
    config.instances = {
      ...config.instances,
      // A current CLI refreshes a resumed session's system prompt, so a level switch resumes instead of starting over.
      claude: { driver: "claudeAgent", config: { cli: here("./testing/fake-claude-cli.ts") }, environment: { FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_DUMP: claudeDump(), FAKE_CLAUDE_VERSION: "2.1.284" } },
      codex: { driver: "codex", config: { cli: here("./testing/fake-codex-app-server.ts") }, environment: { FAKE_CODEX_MODE: "approval", FAKE_CODEX_DUMP: codexDump() } },
      agy: { driver: "antigravityAgent", config: { cli: join(runtime, "agy.ts") }, environment: { ...acp, FAKE_ACP_MODE: "permission", FAKE_ACP_DUMP: agyDump(), FAKE_ACP_RPC_DUMP: agyRpc() } },
      "agy-question": { driver: "antigravityAgent", config: { cli: join(runtime, "agy.ts") }, environment: { ...acp, FAKE_ACP_MODE: "question" } },
    };
    writeFileSync(configPath, JSON.stringify(config));
    const log = openSync(fixture.info.logPath, "a", 0o600);
    server = spawn(process.execPath, ["--experimental-strip-types", here("./index.ts")], {
      cwd: here(".."),
      env: { ...verificationServerEnvironment({}, dataDir, Number(new URL(url).port)), DMZ_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY },
      stdio: ["ignore", log, log],
    });
    closeSync(log);
    await until("the server", async () => {
      try { return (await fetch(url + "/api/health", { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    });
    // Keep the starter bot from taking part.
    const starter = ((await ok("GET", "/api/bots")).bots as any[]).find((bot) => bot.chiefOfStaff);
    if (starter) await ok("PATCH", `/api/bots/${starter.id}`, { chiefOfStaff: false });
  }, 120_000);

  afterAll(async () => {
    try { await waitForExit(server, { signal: "SIGTERM" }); } finally { await fixture?.close(); }
  }, 60_000);

  it("gives Claude the engine's own level on every turn of one bot: full, auto, edits, ask", async () => {
    const bot = await newBot("Claude levels", "claude", claudeModel);
    for (const [turn, [mode, native]] of [["full", "bypassPermissions"], ["auto", "auto"], ["edits", "acceptEdits"], ["ask", "default"]].entries()) {
      await setMode(bot.id, bot.threadId, mode!);
      expect((await thread(bot.id, bot.threadId)).approvalMode).toBe(mode);
      await send(bot.id, bot.threadId, `Verify ${mode}`);
      await until(`the ${mode} turn to reach the engine`, () => existsSync(claudeDump()) && JSON.stringify(json(claudeDump()).prompt ?? "").includes(`Verify ${mode}`));
      await settled(bot.id, bot.threadId);
      const argv: string[] = json(claudeDump()).argv;
      expect(argv[argv.indexOf("--permission-mode") + 1], `turn ${turn} (${mode})`).toBe(native);
      if (turn > 0) expect(argv, `turn ${turn} resumes the conversation`).toContain("--resume");
    }
  }, 120_000);

  for (const model of [agyModel, "gemini-3.8-flash-low"]) {
    it(`runs Antigravity (${model}) in yolo under Full without a card, and asks a person under Ask and Auto`, async () => {
      const bot = await newBot(`Agy ${model}`, "agy", model);
      clearAgyRecords();
      for (const [turn, mode] of ["full", "full", "ask", "auto"].entries()) {
        await setMode(bot.id, bot.threadId, mode);
        const before = (await messages(bot.threadId)).length;
        await send(bot.id, bot.threadId, `Verify ${model} ${mode} turn ${turn}`);
        if (mode === "full") {
          await until("the turn to settle with no card", async () => {
            expect(await pendingCard(bot.threadId), "Full answers the engine's permission itself").toBeUndefined();
            return (await thread(bot.id, bot.threadId)).busy === false && (await messages(bot.threadId)).length > before;
          });
          expect((await messages(bot.threadId)).slice(before).some((message) => message.tool?.name?.includes("(full access)"))).toBe(true);
          await until("the decision", async () =>
            (await decisions(bot.id, bot.threadId)).filter((row) => row.source === "full-access" && row.decision === "auto-approved").length === turn + 1);
        } else {
          const card = await until("the permission card", () => pendingCard(bot.threadId));
          if (mode === "auto") expect(card.held).toBe("The provider requires your approval for this action.");
          expect((await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" })).status).toBe(200);
          await settled(bot.id, bot.threadId);
        }
        const prompted = lastPrompt();
        expect(prompted.mode, `turn ${turn} (${mode})`).toBe(mode === "full" ? "yolo" : "default");
        expect(prompted.model).toBe(model);
        // The same level keeps the live session; a new level changes the credentials, so the conversation is resumed.
        const rpc: string[] = json(agyRpc());
        expect(rpc).toContain(turn < 2 ? "session/new" : "session/resume");
        if (turn < 2) expect(rpc).not.toContain("session/resume");
      }
    }, 150_000);
  }

  it("keeps an Antigravity question interactive under Full", async () => {
    const bot = await newBot("Agy question", "agy-question", agyModel);
    await setMode(bot.id, bot.threadId, "full");
    await send(bot.id, bot.threadId, "Ask me a question under Full");
    const question = await until("the question card", () => pendingCard(bot.threadId));
    expect(question.options).toEqual(["Blue", "Green"]);
    expect((await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: question.requestId, behavior: "answer", message: "Green" })).status).toBe(200);
    await settled(bot.id, bot.threadId);
  }, 90_000);

  describe("a turn another bot sends", () => {
    /** The sender's own conversation has a person's message: what no person asked follows a mandate and shows no card
     * (ADR 0021), so these cases need one to ask. */
    const asked = async (senderId: string, senderThread: string) => {
      await ok("POST", `/api/bots/${senderId}/messages`, { threadId: senderThread, text: "Ask your colleague" });
      await settled(senderId, senderThread);
    };
    const peer = async (senderId: string, senderThread: string, targetId: string, message: string) => {
      const capability = await rawPost("/api/testing/internal-capability", { botId: senderId, threadId: senderThread }, { "x-dmzbot-test-capability": CAPABILITY_KEY });
      expect(capability.status, JSON.stringify(capability.body)).toBe(201);
      const sent = await rawPost("/api/internal/coordinate-bots", { botIds: [targetId], message, consult: true }, { authorization: `Bearer ${capability.body.token}` });
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
      return sent.body.receipts[0].threadId as string;
    };

    it("runs in the target's Full level, auto-approved, and never inherits the sender's Full when the target asks", async () => {
      const target = await newBot("Peer target", "agy", agyModel);
      const sender = await newBot("Peer sender", "claude", claudeModel);
      await asked(sender.id, sender.threadId);
      await setMode(sender.id, sender.threadId, "full");
      // The target's selected conversation is unrelated to the turn it receives.
      const selected = (await ok("POST", `/api/bots/${target.id}/tasks`, { title: "Unrelated selected conversation" })).task.threadId as string;
      await ok("PATCH", `/api/bots/${target.id}`, { approvalMode: "full" });
      await setMode(target.id, selected, "full");

      const workThread = await peer(sender.id, sender.threadId, target.id, "Peer-initiated permission fixture");
      expect(workThread).not.toBe(selected);
      const rows = await until("the auto-approved decision", async () => {
        const found = await decisions(target.id, workThread);
        return found.some((row) => row.source === "full-access") && found;
      });
      await settled(target.id, workThread);
      expect(await pendingCard(workThread)).toBeUndefined();
      await noCardEver(workThread);
      expect(rows.some((row) => row.decision === "card-shown")).toBe(false);
      expect(rows.some((row) => row.source === "full-access" && row.decision === "auto-approved")).toBe(true);
      expect(lastPrompt().mode).toBe("yolo");

      // Revoking the receiving conversation's grant restores prompts, though the sender keeps Full.
      await ok("PATCH", `/api/bots/${target.id}`, { approvalMode: "ask" });
      await setMode(target.id, workThread, "ask");
      expect((await thread(target.id, workThread)).approvalMode).toBe("ask");
      expect((await thread(target.id, selected)).approvalMode).toBe("full");
      expect(await peer(sender.id, sender.threadId, target.id, "Ask target must not inherit sender Full")).toBe(workThread);
      const card = await until("the card for a person", () => pendingCard(workThread));
      expect(lastPrompt().mode).toBe("default");
      const shown = await until("the card-shown decision", async () => (await decisions(target.id, workThread)).find((row) => row.requestId === card.requestId));
      expect(shown.decision).toBe("card-shown");
      expect(shown.source).not.toBe("full-access");
      expect((await api("POST", `/api/threads/${workThread}/respond`, { requestId: card.requestId, behavior: "allow" })).status).toBe(200);
      await settled(target.id, workThread);
    }, 150_000);

    it("treats Custom as Auto: the Codex turn shows its native approval card", async () => {
      const target = await newBot("Custom target", "codex", codexModel);
      const sender = await newBot("Custom sender", "claude", claudeModel);
      // Server mode lets the owner (bots.trust) move a conversation to Custom over the API.
      const moved = await api("PATCH", `/api/bots/${target.id}/tasks/${target.threadId}`, { approvalMode: "custom" });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      await ok("PATCH", `/api/bots/${target.id}`, { approvalMode: "custom" });
      await asked(sender.id, sender.threadId);
      const workThread = await peer(sender.id, sender.threadId, target.id, "Delegated Custom uses the native Auto reviewer");
      expect(workThread).not.toBe(target.threadId);
      const card = await until("the native approval card", () => pendingCard(workThread));
      expect(card.held).toBe("The provider requires your approval for this action.");
      expect((await api("POST", `/api/threads/${workThread}/respond`, { requestId: card.requestId, behavior: "allow" })).status).toBe(200);
      await settled(target.id, workThread);
      const turn = json(codexDump()).calls.find((call: any) => call.method === "turn/start");
      expect(turn?.params.approvalsReviewer).toBe("auto_review");
    }, 120_000);
  });
});
