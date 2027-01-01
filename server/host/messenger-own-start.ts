// What a bot starts by itself with someone outside (spec 2026-12-27-97, sections 2 and 6): the words of a turn the server
// woke it for, sent only for a demand of that conversation in which it owes the next step. Security invariant: a demand is
// read from the server's record, and what may not leave leaves nothing but that record waiting for a yes.
import type { Demand } from "../../shared/demands.ts";
import type { OutFile } from "../messengers/convert.ts";
import type { Starts } from "../messengers/starts.ts";

export interface OwnDemands {
  /** Whether the server woke the bot for the execution that ran last in this conversation. Kept across restarts. */
  woke(threadId: string): boolean;
  /** When that execution began; null when that cannot be told. */
  began(threadId: string): number | null;
  /** The demands of that execution. */
  at(threadId: string): Demand[];
  /** The line this conversation is of. */
  line(threadId: string): string | null;
  /** They wait for the yes of who answers for them, and no card asks for it. */
  kept(demands: readonly Demand[]): void;
  /** The contact of this conversation asked for no more (demands/lifecycle.ts). */
  askedToStop(threadId: string, ends: boolean): void;
  /** Who gives the name of the contact of a line, as the board reads it. */
  namedBy?(name: (lineId: string) => string | null): void;
}

export interface OwnStartDeps {
  demands: OwnDemands;
  /** The same as `woke`, of the turn as it runs, which also knows the work it handed on. */
  live(threadId: string): boolean;
  start: Starts["start"];
}

export interface OwnWords { conversation: string; bot: string; threadId: string; message: string; text?: string; files?: OutFile[] }

/** It waits for a yes already, or nothing is owed by it any more. */
const SAYS_NOTHING: ReadonlySet<Demand["status"]> = new Set(["unassigned", "authorization", "cancelled", "transferred"]);

export function createOwnStart({ demands, live, start }: OwnStartDeps) {
  const woken = (threadId: string): boolean => live(threadId) || demands.woke(threadId);
  return {
    woken,
    /** Security invariant: a turn the server woke answers only what was written after it began. A message before it had its
     * own turn, also one that said nothing, failed or was stopped, and gives this one nobody to answer. */
    older(threadId: string, at: number): boolean {
      if (!woken(threadId)) return false;
      const began = demands.began(threadId);
      return began === null || at < began;
    },
    toContact({ conversation, bot, threadId, message, text = "", files }: OwnWords): void {
      const line = demands.line(threadId);
      const owed = demands.at(threadId).filter((one) => one.owner === bot && one.line === line && one.owes === "bot" && !SAYS_NOTHING.has(one.status));
      const [demand] = owed;
      if (!demand) return;
      const origin = { way: "own" as const, demand: demand.id, ...(demand.person === null ? {} : { person: demand.person }), ...(demand.automation === undefined ? {} : { automation: demand.automation }) };
      // No matter: a demand is none (`starts.matter`), so what the bot starts by itself is counted together.
      const done = start({ conversation, purpose: "to-contact", bot, origin, text, ...(files ? { files } : {}), from: { thread: threadId, message } });
      if (done.ok) return;
      // No yes lets anyone write to who asked for no more.
      if (done.why === "asked") {
        try { demands.askedToStop(threadId, false); } catch (error) { console.error(`messengers: what is owed was not marked (${error instanceof Error ? error.name : "unknown"})`); }
      }
      else demands.kept(owed);
    },
  };
}
export type OwnStart = ReturnType<typeof createOwnStart>;
