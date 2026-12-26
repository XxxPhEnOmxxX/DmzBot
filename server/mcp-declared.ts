// What a person's own server declares about its tools, for a door caller that was not told: a hook sees only the name
// and the arguments (2026-12-13-13, F4c2). It lists the server the way its Test button does, only when neither a saved
// class nor the tool's name settles the call. Without an answer the call keeps the careful class.
import { createHash } from "node:crypto";

import type { ToolClass } from "../shared/action-class.ts";
import { classOfOwnServerTool } from "./action-class.ts";

type Hints = { readOnlyHint?: boolean; destructiveHint?: boolean };
const MAX_SERVERS = 64, LIST_TIMEOUT_MS = 10_000;

export function createMcpDeclared(deps: {
  /** The saved configuration of the server; undefined: there is none. */
  specOf(server: string): unknown;
  savedClass(server: string, tool: string): ToolClass | undefined;
  test(server: string, botId: string, signal: AbortSignal): Promise<{ status?: number; body?: unknown }>;
}) {
  const known = new Map<string, Map<string, Hints>>();

  async function listed(server: string, botId: string, spec: unknown): Promise<Map<string, Hints> | undefined> {
    const key = createHash("sha256").update(`${botId}\0${server}\0${JSON.stringify(spec)}`).digest("hex");
    const before = known.get(key);
    if (before) return before;
    const body = (await deps.test(server, botId, AbortSignal.timeout(LIST_TIMEOUT_MS))).body as { ok?: unknown; tools?: Array<Hints & { name: string }> } | undefined;
    if (body?.ok !== true || !Array.isArray(body.tools)) return undefined;
    const tools = new Map(body.tools.map(({ name, readOnlyHint, destructiveHint }) =>
      [name, { ...(readOnlyHint === undefined ? {} : { readOnlyHint }), ...(destructiveHint === undefined ? {} : { destructiveHint }) }]));
    if (known.size >= MAX_SERVERS) known.delete(known.keys().next().value!);
    known.set(key, tools);
    return tools;
  }

  return {
    /** Adds the declared hints to a door call's body, in place. */
    async fill(botId: string, body: unknown): Promise<void> {
      if (!body || typeof body !== "object") return;
      const call = body as { server?: unknown; tool?: unknown } & Hints;
      const { server, tool } = call;
      if (typeof server !== "string" || typeof tool !== "string" || "readOnlyHint" in call || "destructiveHint" in call) return;
      const spec = deps.specOf(server);
      if (spec === undefined || deps.savedClass(server, tool) !== undefined || classOfOwnServerTool(server, tool, undefined) === null) return;
      try {
        Object.assign(call, (await listed(server, botId, spec))?.get(tool));
      } catch {}
    },
  };
}
