// What an unattended run read from outside, where it sent a request and what the door itself refused, for the
// Automations screen (2026-12-13-13, through automation-log.ts). A turn a person asked for leaves nothing here.
// Security invariant: a line carries no content, path, query, user or password, and no name but a server's or app's own;
// failing to record never releases or holds the action.
import type { TurnRef } from "../../shared/mandate.ts";
import type { OutsideSource } from "../turn-taint.ts";
import type { AutomationLog, WorkEvent } from "./automation-log.ts";

export interface WorkEventsDeps {
  /** host/mandate.ts `unattended`: null for a turn a person asked for. */
  unattended(turn: TurnRef): { subject?: WorkEvent["subject"]; responsible?: string; runId?: string } | null;
  generationOf(threadId: string): string | undefined;
  botOf(threadId: string): string | undefined;
  log(): Pick<AutomationLog, "record" | "events">;
  now?(): number;
}

/** The lines of reads and addresses one run keeps apart; what comes after adds up in one "other" line of its kind. A
 * guard of the log's size, not a rule of the business: a run that visits thousands of places must not push its
 * refusals, or other runs', out of the log. */
const LINES_PER_RUN = 32;
const OTHER = "other";
/** A server's or app's own name (mcp-name.ts, the apps' catalog): anything else is left out. */
const SHORT_NAME = /^[\p{L}\p{N} ._:&+-]{1,64}$/u;
const NAMED = new Set<OutsideSource["kind"]>(["connector", "mcp"]);
const PORTS: Readonly<Record<string, string>> = { "http:": "80", "https:": "443" };
const OPENS: Readonly<Record<string, (args: Record<string, unknown>) => boolean>> = {
  agent_browser_open: () => true,
  agent_browser_navigate: () => true,
  agent_browser_tabs: (args) => args.action === "new",
};

/** Host and port of a remote address, or only its scheme where no host can be told safely; null for anything that stays
 * on this server. `bare`: a browser takes "example.com" for an https address. */
export function addressOf(address: string, { bare = false } = {}): string | null {
  const database = /^(postgres(?:ql)?|mysql):\/\//i.exec(address);
  if (database) {
    // The grammar the database drivers and URL read alike (data/load-address.ts); a looser reading could keep a password.
    const read = /^[a-z]+:\/\/(?:[^:@/?#=&\s]*(?::[^:@/?#=&\s]*)?@)?([A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])(?::(\d{1,5}))?(?:[/?]|$)/i.exec(address);
    const scheme = database[1]!.toLowerCase();
    return read ? `${read[1]!.toLowerCase()}:${read[2] ?? (scheme === "mysql" ? "3306" : "5432")}` : scheme.replace("postgresql", "postgres");
  }
  const storage = /^(s3|gs|az|azure|r2|hf):\/\//i.exec(address);
  if (storage) return storage[1]!.toLowerCase();
  const web = /^https?:\/\//i.test(address) ? address
    : bare && /^(?:localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})(?::\d{1,5})?(?:[/?#]|$)/i.test(address) ? `https://${address}` : null;
  if (!web || !URL.canParse(web)) return null;
  const url = new URL(web);
  return `${url.hostname}:${url.port || PORTS[url.protocol]}`;
}

/** The address a browser tool call opens, by the tool and its own `url` argument. */
export function openedAddress(params: unknown): { tool: string; url: string } | null {
  const call = params as { name?: unknown; arguments?: Record<string, unknown> } | null;
  const tool = typeof call?.name === "string" ? call.name : "";
  const args = call?.arguments;
  if (!Object.hasOwn(OPENS, tool) || !args || typeof args.url !== "string" || !OPENS[tool]!(args)) return null;
  return { tool, url: args.url };
}

export function createWorkEvents(deps: WorkEventsDeps) {
  const clock = deps.now ?? Date.now;

  function record(turn: TurnRef, line: Pick<WorkEvent, "type" | "source" | "tool" | "cls" | "reason" | "needsAttention">, capped: boolean): void {
    try {
      const run = deps.unattended(turn);
      if (!run?.subject || !run.runId) return;
      const log = deps.log();
      let kept = line;
      if (capped) {
        const lines = log.events().filter((one) => one.runId === run.runId && (one.type === "outside-content-read" || one.type === "data-egress") && one.source !== OTHER);
        const known = lines.some((one) => one.type === line.type && one.source === line.source && one.tool === line.tool);
        if (!known && lines.length >= LINES_PER_RUN) kept = { type: line.type, source: OTHER, needsAttention: line.needsAttention };
      }
      log.record({ at: clock(), subject: run.subject, runId: run.runId, threadId: turn.threadId, ...(run.responsible ? { responsible: run.responsible } : {}), ...kept });
    } catch (error) {
      console.error("work events: could not record", error);
    }
  }

  /** The turn running in a conversation now; none, and there is nothing to say whose run it is. */
  const running = (threadId: string): TurnRef | null => {
    const generation = deps.generationOf(threadId);
    return generation === undefined ? null : { botId: deps.botOf(threadId) ?? "", threadId, generation };
  };

  return {
    /** Each time a conversation's turn reads outside content (turn-taint.ts). */
    read(threadId: string, source: OutsideSource): void {
      const turn = running(threadId);
      const name = NAMED.has(source.kind) && source.name && SHORT_NAME.test(source.name) ? source.name : undefined;
      if (turn) record(turn, { type: "outside-content-read", source: name ? `${source.kind}:${name}` : source.kind, needsAttention: false }, true);
    },
    /** A call about to open or download from a remote address. */
    egress(turn: TurnRef, address: string, tool: string, options?: { bare?: boolean }): void {
      const source = addressOf(address, options);
      if (source) record(turn, { type: "data-egress", source, tool, needsAttention: false }, true);
    },
    /** What the door itself refused though the mandate would allow it, or could not check (mandate-gate.ts). */
    refused(turn: TurnRef, tool: string, cls: WorkEvent["cls"], reason: string): void {
      record(turn, { type: "gate-refused", tool, ...(cls ? { cls } : {}), reason, needsAttention: true }, false);
    },
  };
}

export type WorkEvents = ReturnType<typeof createWorkEvents>;
