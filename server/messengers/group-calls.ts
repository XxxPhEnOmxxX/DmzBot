// Who answers a call in a group, and which calls go together (spec 2026-12-27-96, sections 5, 7 and 8).
// Security invariant: a turn has the reach of one person, or of nobody known. What someone else asked never joins it.
import { plain } from "../../shared/trigger-words.ts";
import { isLetter } from "./attend.ts";

export interface GroupCall {
  key: string;
  bot: string;
  /** The person linked to who called, who may use this bot; null for anyone else, and nobody is told which of the two. */
  person: string | null;
}
export type Reach = { person: string } | { outsider: true };
export interface Turn<Call extends GroupCall> { bot: string; reach: Reach; messages: Call[] }

/** What calls an account by the service's own mark: "@account", "/command", "/command@account". */
const MARK = /^(?:[@/]\S+[\s,:]*)+/u;

/** `bots`: those let into the group, the one it was given to first. `answered`: the bot whose message this one answers. */
export function answererOf({ text, answered }: { text?: string; answered: string | null }, bots: readonly string[], nameOf: (bot: string) => string | null): string | null {
  const said = plain(text ?? "").replace(MARK, "");
  let named: { bot: string; length: number } | null = null;
  for (const bot of bots) {
    const name = plain(nameOf(bot) ?? "");
    if (name && name.length > (named?.length ?? 0) && said.startsWith(name) && !isLetter(said[name.length])) named = { bot, length: name.length };
  }
  return named?.bot ?? (answered !== null && bots.includes(answered) ? answered : bots[0] ?? null);
}

/** One turn for each bot and reach, in the order each was first called. */
export function callsOf<Call extends GroupCall>(calls: readonly Call[]): Turn<Call>[] {
  const turns: Turn<Call>[] = [];
  for (const call of calls) {
    const turn = turns.find(({ bot, reach }) => bot === call.bot && ("person" in reach ? reach.person : null) === call.person);
    if (turn) turn.messages.push(call);
    else turns.push({ bot: call.bot, reach: call.person === null ? { outsider: true } : { person: call.person }, messages: [call] });
  }
  return turns;
}

const IN_A_ROW = 10, WITHIN_MS = 10 * 60_000, REST_MS = 60 * 60_000;

/** Another robot may look like a person, and the two would answer each other for ever. This holds back answers to one
 * member who is linked to nobody; it is kept in memory, so a restart counts from nothing. */
export function createEndless(now: () => number = Date.now) {
  const rows = new Map<string, { member: string; times: number[] }>(), resting = new Map<string, number>();
  const keyOf = (group: string, member: string) => JSON.stringify([group, member]);
  const rests = (group: string, member: string): boolean => (resting.get(keyOf(group, member)) ?? 0) > now();
  return {
    rests,
    /** Someone wrote there, whether or not they called the bot. */
    spoke(group: string, member: string): void {
      if (rows.get(group)?.member !== member) rows.delete(group);
    },
    /** True for the answer that makes it rest, which is when to tell of it. */
    answered(group: string, member: string): boolean {
      const at = now(), row = rows.get(group);
      for (const [key, until] of resting) if (until <= at) resting.delete(key);
      if (rests(group, member)) return false;
      const times = [...(row?.member === member ? row.times.filter((time) => at - time < WITHIN_MS) : []), at];
      if (times.length < IN_A_ROW) { rows.set(group, { member, times }); return false; }
      rows.delete(group);
      resting.set(keyOf(group, member), at + REST_MS);
      return true;
    },
  };
}
export type Endless = ReturnType<typeof createEndless>;
