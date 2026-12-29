// What a bot on the map is doing, in one word (2026-12-27-86), from what the app already hears: the same as in the list.
import { sidebarBotStatus } from "@/components/SidebarBotActivity";
import { workingThreadId } from "@/components/SidebarWorkingStep";
import { t } from "@/lib/i18n";
import type { Activity } from "@/lib/ipe-motion/types";
import type { MascotState } from "@/lib/mascot";
import type { LocaleKey } from "@/locales";
import { useIpeStatus } from "@/state/ipe-activity";
import { useHasLiveReply } from "@/state/live-reply";
import { visibleMessages } from "@/state/snapshot-navigation";
import type { Bot } from "@/state/store";
import { useTurnLive, type LiveStatus } from "@/state/turn-status";

export const STUDIO_BOT_STATES = ["ready", "thinking", "writing", "working", "waiting-bot", "needs-you", "done", "failed", "paused", "assembling"] as const;
export type BotState = (typeof STUDIO_BOT_STATES)[number];

/** Why it takes no new work, of what the reading says: "assembling" comes only to who manages the group. */
export type Held = Extract<BotState, "paused" | "assembling">;
export const heldOf = (state: string | undefined): Held | undefined => (state === "paused" || state === "assembling" ? state : undefined);

/** The live signals of one bot, as the hooks of the app give them. */
export interface BotLive {
  /** `ipeStatus`: the most pressing thing in any of its conversations. */
  activity: Activity;
  /** What the turn of the conversation it is working in says it is doing. */
  turn: LiveStatus["activity"] | null;
  /** That conversation has words of a reply to show. */
  reply: boolean;
  /** It takes no new work, by itself, with its group or with every bot. */
  held?: Held;
}

/** The person comes first, then what is going on, then what went wrong. */
export function botState(bot: Bot, { activity, turn, reply, held }: BotLive): BotState {
  const status = sidebarBotStatus(bot, {}, visibleMessages(bot));
  const threads = [bot, ...(bot.tasks ?? [])];
  const onTeammate = status.teammateWait || threads.some((thread) => thread.waitingForTeammates);
  // A live question that is not a permission says "waiting" too, and it is the person it waits for.
  if (status.waiting || activity === "permission" || (activity === "waiting" && !onTeammate)) return "needs-you";
  if (status.working || activity === "working" || activity === "thinking") {
    if (turn === "reply" && reply) return "writing";
    if (turn === "thinking" || turn === "connecting" || (turn === null && activity === "thinking")) return "thinking";
    return "working";
  }
  // The mascot looks worried while a conversation waits for a free computer, but it goes on by itself: no error.
  const dead = threads.some((thread) => thread.activity === "dead"), parked = threads.some((thread) => thread.activity === "parked.computer");
  if (status.failed || dead || (activity === "error" && !parked)) return "failed";
  if (onTeammate) return "waiting-bot";
  if (activity === "success") return "done";
  return held ?? "ready";
}

/** Something of it is under way, or waits for the person or for another bot. */
export const inProgress = (state: BotState | undefined): boolean => state !== undefined && ["thinking", "writing", "working", "waiting-bot", "needs-you"].includes(state);

const WORDS: Record<BotState, LocaleKey> = {
  ready: "studio.state.ready", thinking: "studio.state.thinking", writing: "studio.state.writing", working: "studio.state.working",
  "waiting-bot": "studio.state.waitingBot", "needs-you": "studio.state.needsYou", done: "studio.state.done", failed: "studio.state.failed", paused: "studio.state.paused",
  assembling: "studio.state.assembling",
};
export const stateWord = (state: BotState): string => t(WORDS[state]);

/** What `BotAvatar` is given so that the face agrees with the word, for the states its own signals do not tell. */
export function mascotOf(bot: Bot, state: BotState): { bot: Bot & { failed?: boolean }; state: MascotState } {
  return { bot: state === "failed" ? { ...bot, failed: true } : bot, state: heldOf(state) ? "sleeping" : "idle" };
}

/** `stopped`: the person stopped its last turn, so what it left half said is no answer. */
export function useBotState(bot: Bot, held: Held | undefined): { state: BotState; stopped: boolean } {
  const thread = workingThreadId(bot);
  const { activity } = useIpeStatus(bot);
  const turn = useTurnLive(thread).status?.activity ?? null;
  const reply = useHasLiveReply(thread);
  return { state: botState(bot, { activity, turn, reply, held }), stopped: activity === "interrupted" };
}
