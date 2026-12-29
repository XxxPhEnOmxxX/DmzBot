// The server's own parts a Skill Burger run needs, gathered once at boot: the turn's folder, a capability of another kind
// for the same turn (so an app step meets the connectors gate and a page the browser's), and the chat's event bus.
import { randomUUID } from "node:crypto";

import { parseMcpResponse } from "../connector-tools-list.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { internalRuleOf, internalUseOf } from "../identity/internal-route-permissions.ts";
import { deskReach } from "./desk-caller.ts";
import type { TurnDesk } from "./desk.ts";
import type { BurgerTurn, StepEvent } from "./runs.ts";

/** The calling turn, as the agents capability names it. */
export interface CallingTurn { botId: string; threadId: string; generation: string; roomHandoffId?: string; [field: string]: unknown }

export interface BurgerHostDeps {
  port: number;
  cwd(botId: string, threadId: string): string;
  /** A bearer of `kind` for the same turn. */
  mint(turn: CallingTurn, kind: "connectors" | "computer"): string;
  /** A bearer of the server's own for what a step looks up itself (`flow` in identity/internal-route-permissions.ts). A run
   * with no agents bearer, as a routine's script is, gets none and looks up nothing. */
  mintLookup?(turn: CallingTurn): string;
  /** The bot's browser for this turn, as the turn's browser tools would get it; null while it has none. */
  browser(turn: CallingTurn): Promise<{ env?: Record<string, string | undefined> } | null>;
  /** The chat's event bus, with the engine of the turn that is running in the thread. */
  publish(threadId: string, event: Record<string, unknown>): void;
  /** Whether this turn may change the saved Skill Burger of that name. */
  mayEditBurgers(turn: CallingTurn, name: string): boolean;
  /** The apps this turn's bot is connected to, or null when that can't be told. */
  connectedApps?(turn: CallingTurn): Promise<readonly string[] | null>;
  /** The computer this very turn mounted, or null when it mounted none (or is another turn). */
  desk?(turn: CallingTurn): TurnDesk | null;
}

/** The run's view of the calling turn: `authorization` is the agents bearer the tool call came with. */
export function burgerTurn(host: BurgerHostDeps, turn: CallingTurn, authorization: string | undefined): BurgerTurn {
  const post = async (path: string, token: string, body: unknown, signal: AbortSignal) => {
    try {
      const res = await fetch(`http://127.0.0.1:${host.port}${path}`, body === undefined
        ? { method: "GET", headers: { authorization: `Bearer ${token}` }, signal }
        : { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal });
      // The connectors gate passes the connected-apps service's own framing on, which may be an event stream.
      const parsed = (res.headers.get("content-type")?.includes("text/event-stream")
        ? parseMcpResponse(await res.text(), (body as { id?: unknown } | undefined)?.id) ?? {}
        : await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { ok: res.ok && !parsed.error, body: parsed, status: res.status };
    } catch (error) {
      return { ok: false, body: { error: error instanceof Error ? error.message : String(error) } };
    }
  };
  return {
    botId: turn.botId,
    threadId: turn.threadId,
    cwd: host.cwd(turn.botId, turn.threadId),
    mayEditBurgers: (name) => host.mayEditBurgers(turn, name),
    ...(host.connectedApps ? { connected: () => host.connectedApps!(turn) } : {}),
    desk: () => deskReach(host.desk?.(turn) ?? null),
    publish: (event: StepEvent) => host.publish(turn.threadId, { eventId: randomUUID(), createdAt: new Date().toISOString(), threadId: turn.threadId, itemType: "tool", ...event }),
    async internal(kind, path, body, signal) {
      if (kind === "agents") {
        const bearer = authorization?.replace(/^Bearer\s+/i, "") ?? "";
        if (!bearer) return { ok: false, body: { error: "this run has no capability" } };
        const { pathname } = new URL(path, "http://127.0.0.1");
        const line = body === undefined ? internalRuleOf("GET", pathname) : null, use = line && internalUseOf("GET", line);
        // What the step looks up for itself: under a bearer of the server's own, since the bot need not be able to ask it.
        if (use && "tools" in use && use.flow && host.mintLookup) return post(path, host.mintLookup(turn), body, signal);
        return post(path, bearer, body, signal);
      }
      if (kind === "browser") {
        const browser = await host.browser(turn).catch(() => null);
        const token = browser?.env?.[harnessMcpTokenEnv("browser")];
        return token ? post(path, token, body, signal) : { ok: false, body: { error: "this bot's browser isn't available" } };
      }
      return post(path, host.mint(turn, kind), body, signal);
    },
  };
}
