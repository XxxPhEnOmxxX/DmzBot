// What just happened to a bot, for its balloon on the map (2026-12-27-86). The catalogue is closed: neither a model nor
// chance picks one.
import { lastPreviewable } from "@/components/sidebar-preview";
import { readsChats } from "@/lib/can-chat";
import { citationPreviewText } from "@/lib/citations";
import { plainPreviewText } from "@/lib/plain-preview";
import type { TeamMapSnapshot } from "@/lib/team-map";
import { visibleMessages } from "@/state/snapshot-navigation";
import type { Bot } from "@/state/store";
import { isClientCancellation } from "../../../shared/client-cancel";
import { redactSecretsInText } from "../../../shared/redact";
import type { BotState } from "./bot-state";

/** In the order they are shown when there is no room for all. */
const RANK = { "needs-you": 0, failed: 1, reply: 2, handed: 3, done: 3, writing: 3 } as const;
export type HappeningKind = keyof typeof RANK;

export interface Happening {
  botId: string;
  kind: HappeningKind;
  at: number;
  /** When it goes; null while its state lasts, or until the person opens the bot. */
  until: number | null;
  /** The line of a reply, or the name of the bot handed to. */
  text?: string;
}

export interface HappeningContext {
  botId: string;
  now: number;
  /** The first line of a reply that came with this change, in a conversation of the person's. */
  reply?: string;
  /** The bot it has just handed work to. */
  handed?: string;
  /** Its conversation is already on the screen. */
  open?: boolean;
}

const REPLY_MS = 6_000, SHORT_MS = 4_000;
const BUSY: ReadonlySet<BotState> = new Set(["thinking", "writing", "working", "waiting-bot"]);

export function happeningOf(before: BotState, after: BotState, { botId, now, reply, handed, open }: HappeningContext): Happening | null {
  const say = (kind: HappeningKind, lasts: number | null, text?: string): Happening => ({ botId, kind, at: now, until: lasts === null ? null : now + lasts, ...(text !== undefined && { text }) });
  const changed = before !== after;
  if (changed && (after === "needs-you" || after === "failed")) return open ? null : say(after, null);
  if (handed !== undefined) return say("handed", SHORT_MS, handed);
  if (!changed) return null;
  if (after === "writing") return say("writing", null);
  if (after !== "done" && !(after === "ready" && BUSY.has(before))) return null;
  if (reply) return say("reply", REPLY_MS, reply);
  return after === "done" ? say("done", SHORT_MS) : null;
}

/** The balloons to draw: of the bots in view, the most pressing first, then the newest. */
export function shownBalloons(all: readonly Happening[], visible: ReadonlySet<string>, max = 3): Happening[] {
  return all.filter(({ botId }) => visible.has(botId)).sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.at - a.at).slice(0, max);
}

const LINE_MAX = 160;

/** The first line of what a bot said, cleaned as the list cleans it. */
export function replyLine(said: string): string | null {
  // Masked whole before it is cut: half a secret no longer looks like one.
  for (const line of citationPreviewText(redactSecretsInText(said)).split(/\r?\n/)) {
    const text = plainPreviewText(line);
    if (text) return text.length > LINE_MAX ? `${[...text].slice(0, LINE_MAX).join("")}…` : text;
  }
  return null;
}

/** The first line of the last thing the bot said in the person's conversation. Null when
 * the last word is not the bot's, or the person does not read its conversations. */
export function newestReply(bot: Pick<Bot, "messages" | "activeLeafId" | "settingsOnly">): { id: string; text: string } | null {
  if (!readsChats(bot)) return null;
  const last = lastPreviewable(visibleMessages(bot));
  if (last?.role !== "bot" || last.kind !== "text" || !last.text || isClientCancellation(last.text)) return null;
  const text = replyLine(last.text);
  return text === null ? null : { id: last.id, text };
}

interface Named { id: string; name: string }

/** The bots that work of `botId` is with now. One the person does not see is left out, without a trace. */
export function handedTo(snapshot: TeamMapSnapshot, botId: string, bots: readonly Named[]): Named[] {
  const targets = new Set([...snapshot.running, ...snapshot.queued].filter(({ sourceBotId }) => sourceBotId === botId).map(({ targetBotId }) => targetBotId));
  return bots.filter(({ id }) => targets.has(id)).map(({ id, name }) => ({ id, name }));
}

export interface BotReading {
  state: BotState;
  reply?: { id: string; text: string } | null;
  /** Left out while it is not known. */
  handed?: readonly Named[];
  open?: boolean;
}

export interface Happenings {
  /** How a bot is now. The first time, and right after connecting, it is only learnt. */
  note(botId: string, reading: BotReading): void;
  /** The person opened the bot: what called for them is seen. */
  opened(botId: string): void;
  forget(botId: string): void;
  connected(online: boolean): void;
  /** The same list until something changes. */
  get(): readonly Happening[];
  subscribe(listener: () => void): () => void;
}

/** After connecting, how long the app may still be catching up with what happened meanwhile. */
export const QUIET_AFTER_CONNECTING_MS = 5_000;

export function createHappenings(): Happenings {
  const known = new Map<string, BotReading>(), current = new Map<string, Happening>(), listeners = new Set<() => void>();
  let list: readonly Happening[] = [];
  let quietUntil = Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const publish = () => {
    clearTimeout(timer);
    const now = Date.now();
    for (const [botId, { until }] of current) if (until !== null && until <= now) current.delete(botId);
    const next = Math.min(...[...current.values()].map(({ until }) => until ?? Infinity));
    timer = next === Infinity ? undefined : setTimeout(publish, next - now);
    list = [...current.values()];
    for (const listener of listeners) listener();
  };
  const drop = (botId: string) => { if (current.delete(botId)) publish(); };

  return {
    note(botId, reading) {
      const before = known.get(botId), now = Date.now();
      known.set(botId, { ...reading, handed: reading.handed ?? before?.handed });
      if (!before) return;
      const showing = current.get(botId);
      const over = showing?.until === null && showing.kind !== reading.state;
      if (over) current.delete(botId);
      const fresh = now < quietUntil ? null : happeningOf(before.state, reading.state, {
        botId, now, open: reading.open,
        reply: reading.reply && reading.reply.id !== before.reply?.id ? reading.reply.text : undefined,
        handed: before.handed && reading.handed?.find(({ id }) => !before.handed!.some((one) => one.id === id))?.name,
      });
      const covered = fresh && !over && showing?.until === null && RANK[showing.kind] < RANK[fresh.kind];
      if (fresh && !covered) current.set(botId, fresh);
      if (over || (fresh && !covered)) publish();
    },
    opened(botId) {
      const kind = current.get(botId)?.kind;
      if (kind === "needs-you" || kind === "failed") drop(botId);
    },
    forget(botId) {
      known.delete(botId);
      drop(botId);
    },
    connected(online) { quietUntil = online ? Date.now() + QUIET_AFTER_CONNECTING_MS : Infinity; },
    get: () => list,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
