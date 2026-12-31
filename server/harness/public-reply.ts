// A reply's runtime events as every client receives them: a finished reply's text as its saved message holds it (the
// goal envelope out, credentials and held secrets masked), so the streamed bubble is swapped for the same words; and a
// room reply's words naming the member who speaks them. Streamed words themselves go out as the engine writes them.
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

/** Security: the event that ends a step does not say which tool it was, so it is remembered from the one that starts it. */
function stepShown(event: RuntimeEvent): RuntimeEvent {
  if ((event.type !== "item.started" && event.type !== "item.completed") || event.itemType !== "tool" || !event.itemId) return event;
  const key = `${event.threadId} ${event.itemId}`;
  if (event.type === "item.started") {
    if (!TELLS.test(bridgedCallName(event.title ?? "", event.input, { serverNamed: true }))) return event;
    telling.add(key);
    const { input: _input, ...rest } = event;
    return rest;
  }
  if (!telling.delete(key)) return event;
  const { output: _output, ...rest } = event;
  return rest;
}

export function publicReplyEvent(event: RuntimeEvent, speakerId?: string, botId?: string): RuntimeEvent {
  if (event.type.startsWith("subagent.")) return redactSecrets(event) as RuntimeEvent;
  if (event.type === "item.completed" && event.itemType === "assistant_text") return { ...event, text: savedReplyText(event.text, botId) };
  if (event.type === "content.delta" && event.streamKind === "assistant_text" && speakerId) return { ...event, botId: speakerId };
  return stepShown(event);
}
