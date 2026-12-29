// Tells who answers for a trigger of a channel, in their inbox, that its work failed or that some of what fired it was not
// kept (2026-12-27-99). Never a word of what was written.
import { serverLine } from "../server-lines.ts";
import type { TriggerNotice } from "./messenger-trigger.ts";

const DAY = 24 * 60 * 60_000;

export interface TriggerNewsDeps {
  deliver(to: string, delivery: { kind: "message"; from: { name: string; botId?: string }; text: string; title: string; notify: "incident" }): unknown;
  language(person: string): string | undefined;
  isActive(person: string): boolean;
  botName(id: string): string | null;
}

export function createTriggerNews({ deliver, language, isActive, botName }: TriggerNewsDeps): (news: TriggerNotice) => void {
  /** The failures of each trigger since the last notice. A restart forgets, so one may come early. */
  const failures = new Map<string, { toldAt: number; since: number }>();
  function failed(trigger: string): number | null {
    const last = failures.get(trigger), now = Date.now();
    if (last && now - last.toldAt < DAY) { last.since++; return null; }
    failures.set(trigger, { toldAt: now, since: 0 });
    return (last?.since ?? 0) + 1;
  }
  return ({ type, trigger, name, bot, person }) => {
    try {
      const count = type === "failed" ? failed(trigger) : 0;
      if (count === null || !isActive(person)) return;
      const tongue = language(person), from = type === "failed" ? botName(bot) : null;
      deliver(person, {
        kind: "message", from: from === null ? { name: "DmzBot" } : { name: from, botId: bot }, notify: "incident", title: serverLine(tongue, "server.messengerTriggers.title", { name }),
        // How many were not kept the bot reads; the line here has none, since it is told once a day (trigger-events.ts).
        text: type === "failed" ? serverLine(tongue, "server.messengerTriggers.failed", { count }) : serverLine(tongue, "server.messengerTriggers.dropped"),
      });
    } catch (error) { console.error(`channel triggers: could not tell who answers for ${trigger} (${error instanceof Error ? error.name : "error"})`); }
  };
}
