// Claude by its subscription token in the bots' sandbox (ADR 0017): the person's `claude setup-token` value stays in the
// server's vault, the process holds the broker's token at the broker's address, and the broker asks the vault at each
// request. No sign-in file is in what the process may read. The token here is made up.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BOX_BROKER_PORT, botBox } from "../bot-box/box.ts";
import type { BrokerGrant } from "../bot-box/broker.ts";
import { SandboxNeededError } from "../bot-box/brokered-spawn.ts";
import { DATA_DIR, ensureDirs } from "../config.ts";
import type { ProviderInstance } from "../contracts.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { FAKE_CLI } from "../testing/claude-driver-turns.ts";
import { recordEvents, type EventRecorder } from "../testing/events.ts";
import { serverBoxOn } from "../testing/server-box.ts";
import { serverModeRefusalOf } from "../credential-declaration.ts";
import { onProviderAnswer } from "../host/provider-refusals.ts";
import { CLAUDE_TOKEN_DESTINATION, claudeTokenHeld, takesClaudeToken } from "./claude-token.ts";
import { ClaudeDriver } from "./claude.ts";

const SECRET = "fake-setup-token-0123456789";
const TOKEN = /^dmz_t0_[0-9a-f]{48}$/;
const AT_BROKER = new RegExp(`^http://127\\.0\\.0\\.1:${BOX_BROKER_PORT}/b/(dmz_t0_[0-9a-f]{48})/(declared-[0-9a-f]{8})$`);
const ID = "claude-held";

let scratch: string, home: string, minted: Array<Record<string, BrokerGrant>>;
let instance: ProviderInstance | undefined;
let recorder: EventRecorder | undefined;
const vault = () => createProviderCredentialStore(DATA_DIR);

beforeEach(() => {
  for (const name of Object.keys(process.env)) if (name.startsWith("CLAUDE_CODE_")) vi.stubEnv(name, "");
  ensureDirs();
  chmodSync(FAKE_CLI, 0o755);
  scratch = mkdtempSync(join(process.cwd(), ".dmz-test-claude-token-"));
  home = join(scratch, "home");
  // Somebody's own sign-in on the server's machine, which this instance neither uses nor shows.
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", ".credentials.json"), "{}");
  minted = serverBoxOn(scratch, home, "FAKE_CLAUDE_");
});
afterEach(async () => {
  for (const name of Object.keys(process.env)) if (name.startsWith("FAKE_CLAUDE_")) delete process.env[name];
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  recorder?.stop();
  await instance?.dispose();
  instance = recorder = undefined;
  vault().remove(ID);
  await removeTempDir(scratch);
});

async function start(secret: string | null = SECRET, config: Record<string, unknown> = {}) {
  if (secret) vault().set(ID, secret, CLAUDE_TOKEN_DESTINATION);
  instance = await ClaudeDriver.create({ instanceId: ID, displayName: "Claude", enabled: true, environment: { HOME: home }, config: ClaudeDriver.decodeConfig({ cli: FAKE_CLI, ...config }) });
  recorder = recordEvents(instance.adapter);
  process.env.FAKE_CLAUDE_DUMP = join(scratch, "dump.json");
  process.env.FAKE_CLAUDE_TEXT_DUMP = join(scratch, "text.json");
  return instance;
}
const turn = async (threadId = "t-token") => {
  await instance!.adapter.sendTurn({ threadId, text: "hi", cwd: join(scratch, "work") });
  await recorder!.until((event) => event.type === "turn.completed");
  return recorder!.events.at(-1) as { ok?: boolean };
};
const read = (name: string) => JSON.parse(readFileSync(join(scratch, name), "utf8")) as { argv: string[]; env: Record<string, string | undefined> };
/** Every file below `dir`, read as text. */
function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : [readFileSync(path, "utf8")]; });
}

async function expectBrokered(seen: ReturnType<typeof read>) {
  const at = AT_BROKER.exec(seen.env.ANTHROPIC_BASE_URL ?? "");
  expect(at, seen.env.ANTHROPIC_BASE_URL).toBeTruthy();
  expect(seen.env.CLAUDE_CODE_OAUTH_TOKEN).toMatch(TOKEN);
  expect(seen.env.CLAUDE_CODE_OAUTH_TOKEN).toBe(at![1]);
  expect(seen.env.ANTHROPIC_API_KEY).toBeUndefined();
  const own = join(DATA_DIR, "engine-accounts", ID);
  expect(seen.env.CLAUDE_CONFIG_DIR).toBe(own);
  expect(existsSync(join(own, ".credentials.json"))).toBe(false);
  expect(JSON.stringify([seen, files(scratch), files(own), recorder!.events])).not.toContain(SECRET);
  const grant = minted.map((grants) => grants[at![2]!]).find(Boolean)!;
  expect(grant).toMatchObject({ upstream: "https://api.anthropic.com", header: "authorization" });
  expect(await grant.current!()).toBe(SECRET);
  return grant;
}

describe("Claude by token in the bots' sandbox", () => {
  it("a turn holds the broker's token at the broker's address, and the token stays in the vault", async () => {
    await start();
    expect(await turn()).toMatchObject({ ok: true });
    await expectBrokered(read("dump.json"));
  });

  it("tells the broker's answer to whoever keeps the refusals", async () => {
    const answers: Array<[string, number]> = [];
    onProviderAnswer((instanceId, status) => answers.push([instanceId, status]));
    try {
      await start();
      await turn();
      (await expectBrokered(read("dump.json"))).answered!(401, "t-token");
      expect(answers).toEqual([[ID, 401]]);
    } finally {
      onProviderAnswer(undefined);
    }
  });

  it("a background call does too", async () => {
    await start();
    await instance!.generateText!("remember");
    await expectBrokered(read("text.json"));
  });

  // The sandbox binds the folder the process is named: missing, bubblewrap starts nothing. A background call runs in no
  // engine home, so no other step makes it.
  it("a background call finds the account's folder there", async () => {
    await start();
    const own = join(DATA_DIR, "engine-accounts", ID);
    rmSync(own, { recursive: true, force: true });
    const boxed = vi.mocked(botBox.wrap).getMockImplementation()!;
    const there: boolean[] = [];
    vi.mocked(botBox.wrap).mockImplementation((request) => {
      if (request.env.CLAUDE_CONFIG_DIR === own) there.push(existsSync(own));
      return boxed(request);
    });
    await instance!.generateText!("remember");
    expect(there).toEqual([true]);
  });

  it("a removed token is refused at the next request, with no restart", async () => {
    await start();
    await turn();
    const grant = await expectBrokered(read("dump.json"));
    vault().remove(ID);
    expect(await grant.current!()).toBeNull();
  });

  it("is signed in by its token, without asking the CLI for an account", async () => {
    await start();
    expect(await instance!.snapshot()).toMatchObject({ authenticated: true });
  });

  it("is refused where no sandbox runs to hand the token over", async () => {
    await start();
    vi.spyOn(botBox, "enabled").mockReturnValue(false);
    await expect(instance!.adapter.sendTurn({ threadId: "t-open", text: "hi", cwd: join(scratch, "work") })).rejects.toThrow(new SandboxNeededError().message);
    expect(existsSync(join(scratch, "dump.json"))).toBe(false);
  });

  it("changes nothing for an instance with no token saved", async () => {
    rmSync(join(home, ".claude", ".credentials.json"));
    await start(null);
    expect(await turn()).toMatchObject({ ok: true });
    const seen = read("dump.json");
    expect(seen.env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    expect(seen.env.CLAUDE_CONFIG_DIR).not.toBe(join(DATA_DIR, "engine-accounts", ID));
    expect(minted.flatMap((grants) => Object.keys(grants)).filter((name) => name.startsWith("declared-"))).toEqual([]);
  });

  it("is what server mode accepts as a subscription the server holds", () => {
    const one = { driver: "claudeAgent", instanceId: ID, config: {}, environment: {} };
    const ctx = { serverSubscription: (instance: Parameters<typeof claudeTokenHeld>[0]) => claudeTokenHeld(instance) };
    expect(serverModeRefusalOf(one, ctx as never)).toBe("subscription-login");
    vault().set(ID, SECRET, CLAUDE_TOKEN_DESTINATION);
    expect(serverModeRefusalOf(one, ctx as never)).toBeNull();
  });

  it("is only for an instance that signs in by subscription", () => {
    const of = (config: Record<string, unknown>) => takesClaudeToken({ driver: "claudeAgent", config });
    expect(of({})).toBe(true);
    for (const config of [{ requireApiKey: true }, { managed: true }, { bedrock: true }, { endpointModels: ["m"] }]) expect(of(config), JSON.stringify(config)).toBe(false);
    expect(takesClaudeToken({ driver: "codex", config: {} })).toBe(false);
    // Its own key is what it runs on.
    for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) expect(takesClaudeToken({ driver: "claudeAgent", config: {}, environment: { [name]: "k" } }), name).toBe(false);
  });
});
