import { BotAvatar } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Gesture } from "@/lib/ipe-motion/types";
import { CARD_HEIGHT } from "@/lib/studio/detail";
import { mascotOf, stateWord, type BotState, type Held } from "@/lib/studio/bot-state";
import type { Happening } from "@/lib/studio/happenings";
import type { Bot } from "@/state/store";
import { Balloon } from "./Balloon";
import { BotScreen, BrowsingLine, type ScreenShow } from "./BotScreen";
import { BotStateMark } from "./BotStateMark";
import { NODE_NOTE, NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

/** What the app knows of a bot besides the reading of the structure. */
export interface BotShow {
  /** Left out for a bot the reading has and the list does not. */
  bot?: Bot;
  state: BotState;
  /** The last line of the person's conversation with it. */
  line?: string;
  /** What is being written on the map goes to it. */
  target?: boolean;
  /** A message just went to it from the map; a new one lights its border again. */
  sent?: string;
  /** Its computer, in the look of activity. */
  computer?: ScreenShow;
  /** The site its browser is on, in the same look. */
  browsing?: { site: string; onOpen: (opener: HTMLElement, keyboard: boolean) => void };
}

export function BotNode({ show, held, balloon, gesture, onChoose, ...placed }: PlacedNode & { show?: BotShow; held?: Held; balloon?: Happening; gesture?: Gesture; onChoose: () => void }) {
  const { name, id } = placed.node, color = show?.bot?.color ?? "silver";
  const { bot, state, line, target, sent, computer, browsing }: BotShow = show ?? { state: held ?? "ready" };
  const small = placed.detail < 3;
  const screen = placed.screen ? computer : undefined;
  return <StudioNodeFrame {...placed} name={name} beside={<>{screen && <BotScreen show={screen} />}{!small && browsing && <BrowsingLine name={name} {...browsing} />}</>} toggles={placed.node.children.length > 0 && (!small || placed.open)} raised={balloon !== undefined}>
    {/* The bot's own colour is the current one here: the border and the mark take it, and the text sets its ink. */}
    <div data-bot-color={color} className={cn("bot-identity relative size-full border border-current/55 bg-card", target && "ring-2 ring-accent", small ? "rounded-full" : "rounded-xl")}>
      {small
        ? <NodeFace onClick={onChoose} title={name} label={`${name}, ${stateWord(state)}`} className="gap-2 rounded-full px-4 hover:bg-ink/[0.06]">
          <span data-bot-color={color} aria-hidden className="bot-identity size-4 shrink-0 rounded-full bg-current" />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px]"><bdi>{name}</bdi></span>
          <BotStateMark state={state} word={false} className="shrink-0 text-[14px]" />
        </NodeFace>
        : <NodeFace onClick={onChoose} title={name} className="gap-3 rounded-xl px-5 hover:bg-ink/[0.06]" style={placed.screen ? { height: CARD_HEIGHT } : undefined}>
          <BotAvatar {...(bot ? mascotOf(bot, state) : { bot: { id, name, color } })} label="" size={40} surface="map" rest gesture={gesture} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium leading-[18px]"><bdi>{name}</bdi></span>
            <BotStateMark state={state} word className={cn("flex", NODE_NOTE)} />
            {browsing ? <span aria-hidden className={cn("block", NODE_NOTE)}>&nbsp;</span> : placed.node.asks ? <span className={cn("block truncate text-warning", NODE_NOTE)}>{t(placed.node.asks === 1 ? "studio.node.asks.one" : "studio.node.asks", { count: placed.node.asks })}</span> : line && <span className={cn("block truncate text-ink-tertiary", NODE_NOTE)}><bdi>{line}</bdi></span>}
          </span>
        </NodeFace>}
      {sent && <span key={sent} data-studio-sent aria-hidden className="pointer-events-none absolute -inset-px animate-sent-border rounded-[inherit] border-2 border-accent" />}
    </div>
    {balloon && <Balloon happening={balloon} detail={placed.detail} />}
  </StudioNodeFrame>;
}
