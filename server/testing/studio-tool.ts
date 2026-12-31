// A turn on the isolated server, with what its bot may call for the structure (2026-12-27-91). The fake engine writes the
// arguments of its latest turn, and the bearer is read from there.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { expect, vi } from "vitest";

import { studioViewSchema } from "../../shared/studio.ts";
import type { IdentityServer } from "./identity-server.ts";

export function studioToolBench(server: () => IdentityServer, dump: string) {
  const call = async (cookie: string, method: string, path: string, body?: unknown) => {
    const { status, body: answer } = await server().answer(method, path, cookie, {}, body);
    return { status, body: answer as any };
  };
  const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
    const answer = await call(cookie, method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
    return answer.body;
  };
  /** The turn whose arguments have these words. */
  async function launched(marker: string) {
    let raw = "";
    await vi.waitFor(() => {
      raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
      expect(raw).toContain(marker);
      expect(raw).toContain("DMZ_COMMS_TOKEN");
    }, { timeout: 30_000, interval: 100 });
    const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: Record<string, string> & { DMZ_COMMS_TOKEN: string } } } } };
    const headers = { authorization: `Bearer ${seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}` };
    const internal = async (method: string, path: string, body?: unknown) => {
      const { status, body: answer } = await server().answer(method, `/api/internal/${path}`, undefined, headers, body);
      return { status, body: answer as any };
    };
    return {
      threadId: seen.cwd.split("/").pop()!, env: seen.mcpConfig.mcpServers.agents.env, internal,
      look: (words = "") => internal("GET", `studio${words ? `?look=${encodeURIComponent(words)}` : ""}`),
      change: (operation: object, callId?: string) => internal("POST", "studio", { reason: "Asked", operations: [operation], ...(callId ? { callId } : {}) }),
    };
  }
  const ownBot = async (cookie: string): Promise<string> => (await ok(cookie, "GET", "/api/bots")).bots.find((one: { defaultBot?: unknown }) => one.defaultBot).id;
  const open: { cookie: string; botId: string; threadId: string }[] = [];
  /** Stops what `turnOf` started. The fake engine never ends a turn, and each one left open holds memory the server counts:
   * on a machine with little free, a later turn then waits instead of starting. */
  const release = async () => {
    for (const { cookie, botId, threadId } of open.splice(0)) await ok(cookie, "POST", `/api/bots/${botId}/interrupt`, { threadId });
  };
  /** A turn this person asks for, of their own DmzBot unless told another. */
  async function turnOf(cookie: string, marker: string, botId?: string) {
    const bot = botId ?? await ownBot(cookie), { threadId } = (await ok(cookie, "POST", `/api/bots/${bot}/tasks`, { title: marker })).task;
    rmSync(dump, { force: true });
    await ok(cookie, "POST", `/api/bots/${bot}/messages`, { text: marker, threadId });
    open.push({ cookie, botId: bot, threadId });
    const turn = await launched(marker);
    const card = async (requestId: string) => ((await ok(cookie, "GET", `/api/threads/${threadId}/messages`)).messages as { card?: any }[]).find((one) => one.card?.requestId === requestId)?.card;
    return { ...turn, botId: bot, threadId: threadId as string, card };
  }
  const stateOf = async (cookie: string, node: string) => studioViewSchema.parse(await ok(cookie, "GET", "/api/studio")).nodes.find((one) => one.id === node)?.state;
  return { call, ok, launched, turnOf, ownBot, stateOf, release };
}
