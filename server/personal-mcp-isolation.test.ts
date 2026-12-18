// A person's own MCP server must not reach another person through what DmzBot keeps between turns: the launch an engine
// is started ahead from (engine-prestart.ts) and the tool list a slow mount answers from (mcp-list-cache.ts).
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { BOX_BROKER_PORT, type BoxBroker } from "./bot-box/box.ts";
import { brokerRemoteMcp, forgetBrokeredMcp } from "./bot-box/broker-mcp.ts";
import { openCredentialBroker, type CredentialBroker } from "./bot-box/broker.ts";
import type { McpServerSpec, SendTurnInput } from "./contracts.ts";
import { OPENED_SETTLE_MS, createEnginePrestart } from "./engine-prestart.ts";
import { createPrestartPerson } from "./host/prestart-person.ts";
import { listCacheFile } from "./mcp-list-cache.ts";
import { gateServer } from "./mcp-gate-config.ts";
import { personKeyOf } from "./person-key.ts";

const ANA = personKeyOf("ana"), BIA = personKeyOf("bia");
const ANA_FIRST = "11111111-aaaa-4aaa-8aaa-111111111111", ANA_NEXT = "22222222-aaaa-4aaa-8aaa-222222222222", BIA_NEXT = "33333333-bbbb-4bbb-8bbb-333333333333";
const OWNER: Record<string, string> = { [ANA_FIRST]: ANA, [ANA_NEXT]: ANA, [BIA_NEXT]: BIA };
const dir = mkdtempSync(join(tmpdir(), "dmz-personal-isolation-"));
let credentials: CredentialBroker | undefined;

afterEach(() => { vi.useRealTimers(); forgetBrokeredMcp(); });
afterAll(async () => { await credentials?.close(); rmSync(dir, { recursive: true, force: true }); });

async function broker(): Promise<BoxBroker> {
  credentials ??= await openCredentialBroker({ socketPath: join(dir, "b.sock") });
  return { port: BOX_BROKER_PORT, mintForThread: credentials.mintForThread, touchThread: credentials.touchThread, revoke: credentials.revoke, revokeThread: credentials.revokeThread, lookup: credentials.lookup };
}
const mine = (key: string): Record<string, McpServerSpec> => ({ notes: { type: "http", url: "https://notes.example/mcp", headers: { Authorization: `Bearer ${key}` } } });

describe.skipIf(process.platform === "win32")("a person's own MCP server between turns", () => {
  it("is in no engine started ahead for another person, and no launch that mounts it is written to disk", async () => {
    const custom = brokerRemoteMcp(mine("ana-own-key-000000"), { botId: "bot", threadId: ANA_FIRST }, await broker());
    vi.useFakeTimers();
    const person = createPrestartPerson({
      perPerson: true, audienceOf: (threadId) => `member:${OWNER[threadId]}`, privateTo: (threadId) => OWNER[threadId] ?? null,
      active: () => true, view: () => ({ thread: () => true, level: () => "chat" }),
    });
    const started: SendTurnInput[] = [];
    const file = join(dir, "engine-launches.json");
    let next = ANA_NEXT;
    const prestart = createEnginePrestart({
      adapter: () => ({ prestart: {
        start: async (input) => { started.push(input); return true; }, held: () => true, ready: () => true, running: () => false, drop: () => {},
      } }),
      credentials: new Map(), file, owner: (_bot, threadId) => `member:${OWNER[threadId]}`, person: (threadId) => OWNER[threadId] ?? null, allowed: () => true, blank: () => true, busy: () => false, refused: () => false,
      shape: (botId, threadId) => JSON.stringify(person(botId, threadId)), approval: () => "full", folder: () => `/work/bot/${next}`,
      desktop: () => true, botOf: () => "bot", cursor: () => undefined,
    });
    prestart.note("claude", { threadId: ANA_FIRST, botId: "bot", text: "hello", cwd: `/work/bot/${ANA_FIRST}`, integrations: { custom } } as SendTurnInput, true);

    next = BIA_NEXT;
    prestart.threadMade("bot", BIA_NEXT);
    prestart.threadSeen(BIA_NEXT);
    await vi.advanceTimersByTimeAsync(OPENED_SETTLE_MS + 1);
    expect(started).toEqual([]);

    next = ANA_NEXT;
    prestart.threadMade("bot", ANA_NEXT);
    expect(started.map((input) => input.threadId), "her own next conversation still starts ahead").toEqual([ANA_NEXT]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(existsSync(file) ? readFileSync(file, "utf8") : "").not.toContain("dmz_t0_");
  });

  it("answers its tool list from no file another person's mount reads", async () => {
    const boxed = await broker();
    const file = (threadId: string, key: string) => {
      const spec = brokerRemoteMcp(mine(key), { botId: "bot", threadId }, boxed).notes;
      const gated = gateServer({ name: "notes", server: spec, threadId, budget: 8_000, gateRemote: true });
      expect(gated, "a gated URL server is one the cache covers").not.toBeNull();
      return listCacheFile(dir, "bot", "notes", gated, threadId);
    };
    expect(file(ANA_FIRST, "ana-own-key-000000")).not.toBe(file(BIA_NEXT, "bia-own-key-000000"));
  });
});
