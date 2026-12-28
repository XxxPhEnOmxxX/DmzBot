// What the review of a line of work gets in place of its conversation, read from the server's own records
// (work-lines/line-review.ts says why, and what comes back out).
import type { FlowDocument } from "../../shared/event-channel.ts";
import type { ReviewMessage } from "../skill-review.ts";
import { mentionsKey, type SeenValues, seenValues } from "../work-lines/key-guard.ts";
import type { LineProcedure } from "../work-lines/line-review.ts";
import { procedureOf, procedureText } from "../work-lines/procedure.ts";
import { noticeValues } from "./event-channel-prompt.ts";

export interface LineReviewDeps {
  isSubject(threadId: string): boolean;
  unread(threadId: string): boolean;
  /** The conversation as the bot's engine has it, and everything it ever held. */
  path(threadId: string): readonly ReviewMessage[];
  messages(threadId: string): readonly ReviewMessage[];
  /** The bot's own instructions. */
  instructions(botId: string): string;
  skills(botId: string): string[];
  /** The channel that opened it; null when none did or it is gone. */
  flow(threadId: string): Pick<FlowDocument, "nodes"> | null;
}

/** The fields a channel's events are told apart by. Null: they cannot be known. */
function keyFields(flow: Pick<FlowDocument, "nodes"> | null): ReadonlySet<string> | null {
  const names = (flow?.nodes ?? []).flatMap((node) => { const { type, key } = node as { type: string; key?: unknown }; return type === "subject" && Array.isArray(key) ? key.filter((name): name is string => typeof name === "string") : []; });
  return names.length ? new Set(names) : null;
}

export function createLineReview(deps: LineReviewDeps) {
  function seen(threadId: string): SeenValues | null {
    if (deps.unread(threadId)) return null;
    const all = [...new Set([...deps.messages(threadId), ...deps.path(threadId)])], fields = keyFields(deps.flow(threadId));
    const texts = all.flatMap(({ text, tool }) => [text, tool?.name, tool?.summary, tool?.input, tool?.output].filter((one): one is string => typeof one === "string"));
    // Where the key's own fields are not known, any value an event brought may be it.
    const keys = all.flatMap(({ role, text }) => (role === "user" && text ? noticeValues(text) : [])).flatMap(({ name, value }) => (fields === null || fields.has(name) ? [value] : []));
    return seenValues(texts, keys);
  }

  return {
    /** What a conversation had that may not leave it, of a line or not. Null: it cannot be known. */
    seen,
    /** "none": not of a line. Null: a line that cannot be known now, so nothing of it is reviewed. */
    of(botId: string, threadId: string): LineProcedure | "none" | null {
      if (deps.unread(threadId)) return null;
      if (!deps.isSubject(threadId)) return "none";
      const values = seen(threadId), instructions = deps.instructions(botId);
      if (!values) return null;
      return {
        steps: procedureText(procedureOf(deps.path(threadId), { skills: deps.skills(botId), seen: values, bot: botId })),
        instructions,
        repeats: (text, known) => mentionsKey(text, values, `${instructions}\n${known}`),
      };
    },
  };
}
