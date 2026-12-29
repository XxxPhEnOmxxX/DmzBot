// What became of a message sent from the map to one or more bots (2026-12-27-86): a line for each.
import { endedOnFailure } from "@/lib/mascot";
import { visibleMessages } from "@/state/snapshot-navigation";
import type { Bot, Message } from "@/state/store";
import { replyLine } from "./happenings";

export interface SendLine {
  botId: string;
  threadId: string;
  state: "sent" | "queued" | "writing" | "answered" | "failed";
  /** The first line of the answer. */
  line?: string;
}

/** One bot's copy of the message. `failed`: the server did not take it, and it may go again. */
export interface Send { botId: string; threadId: string; sendId: string; text: string; studioFocus?: string[]; state: "sending" | "taken" | "failed" }

export function sendsOf(botIds: readonly string[], bots: readonly Pick<Bot, "id" | "threadId">[], text: string, newId: () => string, studioFocus?: string[]): Send[] {
  return botIds.flatMap((botId) => {
    const bot = bots.find(({ id }) => id === botId);
    return bot ? [{ botId, threadId: bot.threadId, sendId: newId(), text, ...(studioFocus && { studioFocus }), state: "sending" as const }] : [];
  });
}

const withState = (sends: readonly Send[], sendId: string, state: Send["state"]): Send[] => sends.map((send) => (send.sendId === sendId ? { ...send, state } : send));

/** The server took one, or did not. */
export const settled = (sends: readonly Send[], sendId: string, taken: boolean): Send[] => withState(sends, sendId, taken ? "taken" : "failed");

/** The one to send again, under the same id, so that a message that had arrived after all is not there twice. */
export function againTo(sends: readonly Send[], sendId: string): { sends: readonly Send[]; send: Send | null } {
  const failed = sends.find((send) => send.sendId === sendId && send.state === "failed");
  if (!failed) return { sends, send: null };
  const next = withState(sends, sendId, "sending");
  return { sends: next, send: next.find((send) => send.sendId === sendId)! };
}

/** What the bot said to the message: up to the next one it was sent, unless it had said nothing until then. */
function answerTo(messages: readonly Message[], sendId: string): { said: Message[]; over: boolean } | null {
  const at = messages.findLastIndex((message) => message.sendId === sendId);
  if (at < 0) return null;
  const said: Message[] = [];
  for (const message of messages.slice(at + 1)) {
    if (message.role === "bot") said.push(message);
    else if (said.some(({ kind }) => kind === "text")) return { said, over: true };
  }
  return { said, over: said.some(({ turnTerminal }) => turnTerminal) };
}

/** `queue`, `busy` and `writing` are of the conversation the message went to. */
export function sendLine({ botId, threadId, sendId, text, state }: Send, bot: Pick<Bot, "threadId" | "messages" | "activeLeafId"> | undefined,
  { queue, busy, writing }: { queue: readonly { text: string }[]; busy: boolean; writing: boolean }): SendLine {
  const line = (now: SendLine["state"], said?: string): SendLine => ({ botId, threadId, state: now, ...(said && { line: said }) });
  if (state === "failed") return line("failed");
  // The app holds the messages of one conversation of each bot: of another, only that it was sent is known.
  if (bot?.threadId !== threadId) return line("sent");
  const answer = answerTo(visibleMessages(bot), sendId);
  if (!answer) return line(queue.some((waiting) => waiting.text === text) ? "queued" : "sent");
  if (!answer.over && writing) return line("writing");
  if (!answer.over && busy) return line("sent");
  if (endedOnFailure(answer.said)) return line("failed");
  const last = answer.said.findLast(({ kind, text: words }) => kind === "text" && words);
  return last ? line("answered", replyLine(last.text!) ?? undefined) : line("sent");
}
