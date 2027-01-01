// The work of a trigger speaking in its group (spec 2026-12-27-99, section 5).
// Security invariants: a member chooses part of what the bot reads and everyone there reads what it answers, so a line that
// ever reached anything its group may not see never speaks again. The mark is of the line, since its notes pass from one
// work to the next; it is written before the call goes, it stays while anything of the line does (messenger-trigger-lines.ts),
// and what cannot be written or read is a no.
import type { ActionClass } from "../../shared/action-class.ts";
import type { CapabilityId } from "../../shared/capabilities.ts";
import type { TriggerSaw } from "../../shared/messengers.ts";
import type { GroupTool } from "../identity/messenger-groups.ts";
import type { MessengerDb } from "../messengers/db.ts";
import { offOnEngine } from "../tool-groups.ts";
import { routeInGroup } from "./messenger-group-reach.ts";

export interface TriggerTurn { botId: string; threadId: string; generation: string }
/** `group`: the conversation of the group the line is about, as the server keeps it; null for a channel that fell. */
export interface TriggerLineOf { line: string; group: string | null }
export interface LineReachDeps {
  store: Pick<MessengerDb, "db">;
  /** Null for a turn that is of no trigger. */
  lineOf(turn: TriggerTurn): TriggerLineOf | null;
  /** The marks of the group, read at the call. */
  marks(group: string): readonly GroupTool[];
  /** The bot's own connection, and not one a person lends their turns. */
  connects(bot: string, connection: string): boolean;
  /** What the call does now; null is reading. */
  classOf(connection: string, tool: string, call: Record<string, unknown>): ActionClass | null;
  /** Whether the engine reaches anything without asking the server. */
  ownTools(turn: TriggerTurn): boolean;
  /** Whether the mandate lets it run commands, open files and use the browser. */
  commands(turn: TriggerTurn): boolean;
  now?(): number;
}

/** MCP methods that hand the model no content of the server's. */
const LISTS: ReadonlySet<unknown> = new Set(["initialize", "ping", "tools/list", "resources/list", "prompts/list"]);
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const unread = (read: () => boolean): boolean => { try { return read(); } catch { return true; } };

/** Only an engine that can be told to leave out all three has nothing of its own, and only while it loads no setup of
 * this machine. */
export function engineHasOwnTools({ off, driverKind, inheritsUserConfig }: { off: readonly CapabilityId[]; driverKind: string | undefined; inheritsUserConfig: boolean }): boolean {
  const left = driverKind === undefined ? [] : offOnEngine(off, driverKind);
  return inheritsUserConfig || !(["files", "web", "subagents"] as const).every((id) => left.includes(id));
}

export function createLineReach({ store, lineOf, marks, connects, classOf, ownTools, commands, now = Date.now }: LineReachDeps) {
  /** Whether the mark is there now. */
  function mark(line: string, saw: TriggerSaw): boolean {
    try {
      store.db.prepare("INSERT INTO trigger_lines (line, saw, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(line, saw, now());
      return true;
    } catch {
      console.error("channel triggers: could not keep what a line saw, so the call is refused");
      return false;
    }
  }

  function clean(line: string): boolean {
    try { return store.db.prepare("SELECT 1 FROM trigger_lines WHERE line = ?").get(line) === undefined; }
    catch { return false; }
  }

  /** Whether a call to a connection shows only what the group may see: a listed read of one marked "consult and act". */
  function shown(turn: TriggerTurn, group: string, route: string, body: unknown): boolean {
    if (route.endsWith("/connectors/mcp")) return LISTS.has(record(body).method) || String(record(body).method).startsWith("notifications/");
    const { server, tool } = record(body);
    if (typeof server !== "string" || typeof tool !== "string" || !connects(turn.botId, server)) return false;
    const found = marks(group).find((one) => one.bot === turn.botId && one.connection === server);
    return found?.mark === "read-act" && found.reads.includes(tool) && classOf(server, tool, record(body)) === null;
  }

  return {
    clean,
    /** The mark of a line, for the screen; null also where it cannot be read. */
    seen(line: string): { at: number; saw: TriggerSaw } | null {
      try {
        const row = store.db.prepare("SELECT saw, at FROM trigger_lines WHERE line = ?").get(line);
        return row ? { at: Number(row.at), saw: row.saw as TriggerSaw } : null;
      } catch { return null; }
    },
    /** As the work of a turn begins: what its engine reaches by itself is seen by nobody else. */
    begin(turn: TriggerTurn): boolean {
      const of = lineOf(turn);
      if (!of) return true;
      if (unread(() => commands(turn))) return mark(of.line, "command");
      return unread(() => ownTools(turn)) ? mark(of.line, "engine") : true;
    },
    /** Before an internal route answers. False: the call must not go, since what it saw could not be kept. */
    async before(turn: TriggerTurn, method: string, path: string, readBody: () => Promise<unknown>): Promise<boolean> {
      let of: TriggerLineOf | null;
      try { of = lineOf(turn); } catch { return false; }
      if (!of) return true;
      const kind = routeInGroup(method, path);
      if (kind === "open") return true;
      if (path === "/api/internal/messenger" && record(await readBody()).action === "speak") return true;
      if (kind === "closed") return mark(of.line, "route");
      const body = await readBody(), group = of.group;
      let seen = false;
      try { seen = group !== null && shown(turn, group, path, body); } catch {}
      return seen ? true : mark(of.line, "connection");
    },
  };
}
export type LineReach = ReturnType<typeof createLineReach>;

export type TriggerSaid = { ok: true } | { ok: false; why: "mode" | "quiet" | "mandate" | "limit" | "saw-more" | "unknown" };
export interface TriggerSpeechDeps {
  lineOf: LineReachDeps["lineOf"];
  reach: Pick<LineReach, "begin" | "clean">;
  /** Whether the mandate of this turn includes sending and paying. */
  mandated(turn: TriggerTurn): boolean;
  /** The group's own way out, with its mode, its pause and its hourly ceiling (spec 2026-12-27-96, P11). */
  speak(group: string, bot: string, text: string): { ok: true; id: string } | { ok: false; why: "mode" | "quiet" | "limit" | "unknown"; afterMs: number | null };
}

export function createTriggerSpeech({ lineOf, reach, mandated, speak }: TriggerSpeechDeps) {
  return {
    say(turn: TriggerTurn, text: string): TriggerSaid {
      const no = (why: Exclude<TriggerSaid, { ok: true }>["why"]): TriggerSaid => ({ ok: false, why });
      try {
        const of = lineOf(turn);
        if (!of) return no("unknown");
        // What it reaches by itself may have changed since the work began, whether or not it has a group now.
        const kept = reach.begin(turn);
        if (of.group === null) return no("mode");
        if (!kept || !reach.clean(of.line)) return no("saw-more");
        if (!mandated(turn)) return no("mandate");
        const sent = speak(of.group, turn.botId, text);
        return sent.ok ? { ok: true } : no(sent.why);
      } catch { return no("unknown"); }
    },
  };
}
