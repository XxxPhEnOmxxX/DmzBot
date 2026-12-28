// What a bot's turn is told of what is still open (ADR 0036): its own line's by title, another line's by where it stands
// alone, and in its group's room the group's to whoever leads it. Security invariants: nothing here is put on record or
// marks a turn, so no word of another line is in it, nor a title written from what another conversation read of outside.
import type { Demand, DemandSeen } from "../../shared/demands.ts";
import { clean } from "../records-block.ts";
import { said, standing } from "./wake-prompt.ts";
import type { DemandLifecycle } from "./lifecycle.ts";
import type { DemandAsker, DemandView } from "./view.ts";

export const DEMANDS_ROWS = 30, DEMANDS_BYTES = 3_000;

/** `rows`: how many it tells. `threads`: the conversations those stand for. */
export interface DemandBoard { text: string; rows: number; threads: ReadonlySet<string> }
export const NO_BOARD: DemandBoard = { text: "", rows: 0, threads: new Set() };

export interface DemandPromptDeps {
  view: Pick<DemandView, "owedIn">;
  life: Pick<DemandLifecycle, "working" | "demandsOfTurn"> & { demands: Pick<DemandLifecycle["demands"], "threadsOf"> };
  /** Whether this conversation already read whatever outside content the demand's words may come from. */
  clean(demand: string, thread: string | undefined): boolean;
}

const HEAD = "\n\nStill open, as DmzBot keeps it (id, what, where it stands):", FOOT = "\nRead, change or close one with demands; if what is asked now is one of these, say so with same.";
const STATUS: Partial<Record<Demand["status"], string>> = { unassigned: "nobody has it", active: "under way", waiting: "waits", authorization: "waits for permission", stalled: "stopped" };
const due = (at: number): string => `due ${new Date(at).toISOString().slice(0, 16)}Z`;

export function createDemandPrompt({ view, life, clean: heard }: DemandPromptDeps) {
  function row({ demand, seen }: { demand: Demand; seen: DemandSeen }, { self, thread }: DemandAsker): string {
    const now = life.working(demand.id) ? ["a turn is at it now"] : [];
    if (seen.view === "outline") {
      const whose = seen.opens ? ["another line, read tells the rest"] : seen.owner && seen.owner.id !== self ? [`with ${clean(seen.owner.name, 40)}`] : [];
      return `${seen.id}: ${[...(seen.label ? [clean(seen.label, 40)] : []), STATUS[seen.status] ?? seen.status, ...whose, ...now].join("; ")}`;
    }
    const title = heard(demand.id, thread) ? said(demand.title) : "read tells what";
    return `${demand.id}: ${[title, demand.status === "stalled" ? `stopped${demand.reason ? ` (${demand.reason})` : ""}` : standing(demand), ...(demand.raised && demand.owes === "person" ? ["same only if what is written now answers it"] : []), ...now, ...(demand.urgent ? ["urgent"] : []), ...(demand.dueAt === null ? [] : [due(demand.dueAt)])].join("; ")}`;
  }
  /** Security: also what the list of the tool gives, so listing marks nothing either. */
  const listed = (who: DemandAsker): string[] => view.owedIn(who).map((one) => row(one, who));

  return {
    listed,
    /** Empty with nothing open. The urgent and the earlier due come first. */
    demandBoard(who: DemandAsker): DemandBoard {
      const fresh = new Set(who.thread === undefined ? [] : life.demandsOfTurn(who.thread));
      // What this turn was just asked is in front of it.
      const open = view.owedIn(who).filter(({ demand }) => !(demand.version === 1 && fresh.has(demand.id)));
      if (!open.length) return NO_BOARD;
      const rows = open.slice(0, DEMANDS_ROWS).map((one) => `\n- ${row(one, who)}`);
      const whole = (count: number) => HEAD + rows.slice(0, count).join("") + (count < open.length ? `\n${open.length - count} more: demands lists them.` : "") + FOOT;
      let count = rows.length;
      while (count > 0 && Buffer.byteLength(whole(count)) > DEMANDS_BYTES) count--;
      return { text: whole(count), rows: count, threads: new Set(open.slice(0, count).flatMap(({ demand }) => life.demands.threadsOf(demand.id))) };
    },
  };
}

export type DemandPrompt = ReturnType<typeof createDemandPrompt>;
