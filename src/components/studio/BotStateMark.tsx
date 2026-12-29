import { Circle, CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleEllipsis, CirclePause, CircleX, Clock3, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { stateWord, type BotState } from "@/lib/studio/bot-state";

const MARKS: Record<BotState, readonly [LucideIcon, string]> = {
  ready: [Circle, "text-ink-tertiary"],
  thinking: [CircleDashed, "text-accent-text"],
  writing: [CircleEllipsis, "text-accent-text"],
  working: [CircleDot, "text-accent-text"],
  "waiting-bot": [Clock3, "text-ink-secondary"],
  "needs-you": [CircleAlert, "text-warning"],
  done: [CircleCheck, "text-success"],
  failed: [CircleX, "text-danger"],
  paused: [CirclePause, "text-ink-tertiary"],
  assembling: [Wrench, "text-ink-tertiary"],
};

/** A shape of its own for each state, and its word where there is room. It takes the size of the text around it, so that
 * each level of the map keeps both legible. */
export function BotStateMark({ state, word, className }: { state: BotState; word: boolean; className?: string }) {
  const [Icon, tone] = MARKS[state];
  return <span data-bot-state-mark={state} className={cn("inline-flex min-w-0 items-center gap-[0.4em]", className)} {...(!word && { role: "img", "aria-label": stateWord(state) })}>
    <Icon size="1em" aria-hidden="true" className={cn("shrink-0", tone)} />
    {word && <span className="truncate text-ink-secondary">{stateWord(state)}</span>}
  </span>;
}
