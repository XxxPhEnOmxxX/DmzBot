// What a refusal for want of a permission leaves on the real server (ADR 0021): a line in the conversation and one on the
// Audit page, and for unattended work also the automation log and one notice to its responsible per run.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-agent-denials-"));
const dump = join(folder, "spawn.json");
const LATER = () => ({ type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 });
let server: IdentityServer;
let owner: string, ana: string;
let bot: string;

type Turn = { threadId: string; token: string };
async function launched(marker: string): Promise<Turn> {
  let raw = "";
  await vi.waitFor(() => {
    raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    expect(raw).toContain(marker);
    expect(raw).toContain("DMZ_COMMS_TOKEN");
  }, { timeout: 30_000, interval: 100 });
  const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
  return { threadId: seen.cwd.split("/").pop()!, token: seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN };
}
const publish = (turn: Turn) => server.answer("POST", "/api/internal/pages/publish", undefined, { authorization: `Bearer ${turn.token}` }, { botId: bot, threadId: turn.threadId });
/** Stops the turn and waits until its bearer is gone, which is when the refusals are written. */
async function stop(who: string, turn: Turn) {
  await server.answer("POST", `/api/bots/${bot}/interrupt`, who, {}, { threadId: turn.threadId });
  await vi.waitFor(async () => expect((await publish(turn)).status).toBe(401), { timeout: 30_000, interval: 100 });
}
type AuditLine = { event: string; details: Record<string, unknown> };
const denied = async () => ((await server.answer("GET", "/api/identity/audit?type=agents", owner)).body.events as AuditLine[]).filter((line) => line.event === "agents.denied");
const lines = async (who: string, threadId: string) => JSON.stringify((await server.answer("GET", `/api/threads/${threadId}/messages`, who)).body);
const inbox = async (who: string) => JSON.stringify((await server.answer("GET", "/api/inbox", who)).body);
const log = () => {
  const file = join(dirname(server.dumpPath), "automation-log.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { events: Record<string, unknown>[] }).events : [];
};

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  ana = server.cookieFor(["routines.create"]);
  bot = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "pages"))).body.bot as { id: string }).id;
  expect((await server.answer("PUT", `/api/bots/${bot}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("a refusal for want of a permission", () => {
  it("in a person's turn, is told in the conversation and recorded on the Audit page, with no inbox notice or log line", async () => {
    const threadId = ((await server.answer("POST", `/api/bots/${bot}/tasks`, ana)).body.task as { threadId: string }).threadId;
    expect((await server.answer("POST", `/api/bots/${bot}/messages`, ana, {}, { text: "count the chairs", threadId })).status).toBeLessThan(300);
    const turn = await launched("count the chairs");
    expect((await publish(turn)).status).toBe(403);
    expect((await publish(turn)).status).toBe(403);
    await stop(ana, turn);
    expect((await lines(ana, threadId)).match(/chat\.notice\.agentPermission/g)).toHaveLength(1);
    expect(await denied()).toMatchObject([{ details: { botName: "Nova", permission: "publish.create", route: "POST /api/internal/pages/publish", count: 2 } }]);
    expect(await inbox(ana)).not.toContain("Action refused");
    expect(log()).toEqual([]);
  }, 90_000);

  it("in a routine's runs, is logged and told to its author once per run", async () => {
    const made = await server.answer("POST", "/api/routines", ana, {}, { name: "CHAIRS", prompt: "CHAIRS now", botId: bot, enabled: true, schedule: LATER() });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = (made.body.routine as { id: string }).id;
    for (const run of [1, 2]) {
      rmSync(dump, { force: true });
      expect((await server.answer("POST", `/api/routines/${id}/run`, ana)).status).toBe(201);
      const turn = await launched("CHAIRS now");
      expect((await publish(turn)).status).toBe(403);
      expect((await publish(turn)).status).toBe(403);
      await stop(ana, turn);
      expect((await inbox(ana)).match(/CHAIRS: 2 action\(s\) refused/g)).toHaveLength(run);
    }
    expect(log()).toMatchObject([1, 2].map(() => ({ type: "mandate-refused", subject: { kind: "routine", id }, reason: "responsible-lacks", count: 2, needsAttention: true })));
    expect(new Set(log().map((line) => line.runId)).size).toBe(2);
    expect(await denied()).toHaveLength(3);
  }, 120_000);
});
