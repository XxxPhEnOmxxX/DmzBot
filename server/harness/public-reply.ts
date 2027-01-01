// A reply's runtime events as every client receives them: a finished reply's text as its saved message holds it (the
// goal envelope out, credentials and held secrets masked), so the streamed bubble is swapped for the same words; and a
// room reply's words naming the member who speaks them. Streamed words themselves go out as the engine writes them.
import type { SubagentEntry } from "../../packages/phone-protocol/src/subagents.ts";
import type { RuntimeEvent } from "../contracts.ts";
import { redactSecrets, redactSecretsInText } from "../redact.ts";
import { visibleCoordinatorText } from "../group-goal-run.ts";
import { bridgedCallName } from "../agents-bridge-names.ts";
import { TELLS } from "../setup-card-view.ts";

/** A finished reply as its saved message holds it. */
export function savedReplyText(text: string, botId?: string): string {
  return redactSecretsInText(text.includes("dmzbot-goal>") ? visibleCoordinatorText(text) : text, botId);
}

/** Steps running now whose tool answers with what a card shows. */
const telling = new Set<string>();
const tells = (title: string, input: unknown) => TELLS.test(bridgedCallName(title, input, { serverNamed: true }));
const letGo = (run: string) => { for (const key of telling) if (key.startsWith(run)) telling.delete(key); };

/** A child run's step, by the name its first word of it gave: its answer comes without one. */
function entryShown(run: string, entry: SubagentEntry): SubagentEntry {
  if (entry.kind !== "tool") return entry;
  if (entry.name !== undefined && tells(entry.name, entry.input)) telling.add(run + entry.itemId);
  if (!telling.has(run + entry.itemId)) return entry;
  const { input: _input, output: _output, ...rest } = entry;
  return rest;
}

/** Security: the event that ends a step does not say which tool it was, so it is remembered from the one that starts it,
 * until its turn or its child run ends. */
function stepShown(event: RuntimeEvent): RuntimeEvent {
  if (event.type === "turn.completed") letGo(`${event.threadId} `);
  if (event.type === "subagent.completed") letGo(`${event.threadId}/${event.agentId} `);
  if (event.type === "subagent.updated" && event.entries) return { ...event, entries: event.entries.map((entry) => entryShown(`${event.threadId}/${event.agentId} `, entry)) };
  if ((event.type !== "item.started" && event.type !== "item.completed") || event.itemType !== "tool" || !event.itemId) return event;
  const key = `${event.threadId} ${event.itemId}`;
  if (event.type === "item.started") {
    if (!tells(event.title ?? "", event.input)) return event;
    telling.add(key);
    const { input: _input, ...rest } = event;
    return rest;
  }
  if (!telling.delete(key)) return event;
  const { output: _output, ...rest } = event;
  return rest;
}

export function publicReplyEvent(event: RuntimeEvent, speakerId?: string, botId?: string): RuntimeEvent {
  if (event.type.startsWith("subagent.")) return stepShown(redactSecrets(event) as RuntimeEvent);
  if (event.type === "item.completed" && event.itemType === "assistant_text") return { ...event, text: savedReplyText(event.text, botId) };
  if (event.type === "content.delta" && event.streamKind === "assistant_text" && speakerId) return { ...event, botId: speakerId };
  return stepShown(event);
}
