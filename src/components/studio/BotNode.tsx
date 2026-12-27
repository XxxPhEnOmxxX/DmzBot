import { BotAvatar, type BotAvatarProps } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { NODE_NOTE, NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

export type ShownState = "ready" | "thinking" | "writing" | "working" | "waiting-bot" | "needs-you" | "done" | "failed" | "paused";

/** What the app knows of a bot besides the reading of the structure. */
export interface BotShow {
  avatar?: BotAvatarProps["bot"];
  state: ShownState;
  /** The state in words. */
  word: string;
  /** The last line of the person's conversation with it. */
  line?: string;
}

const DOT: Record<ShownState, string> = {
  ready: "bg-ink-tertiary", thinking: "bg-success", writing: "bg-success", working: "bg-success", "waiting-bot": "border border-success",
  "needs-you": "bg-warning", done: "bg-accent", failed: "bg-danger", paused: "border border-ink-tertiary",
};

export function BotNode({ show, paused, onChoose, ...placed }: PlacedNode & { show?: BotShow; paused: boolean; onChoose: () => void }) {
  const { name, id } = placed.node, color = show?.avatar?.color ?? "silver";
  const { state, word, line }: BotShow = show ?? (paused ? { state: "paused", word: t("studio.state.paused") } : { state: "ready", word: t("studio.state.ready") });
  const dot = <span aria-hidden data-bot-dot={state} className={cn("size-2 shrink-0 rounded-full", DOT[state])} />;
  const small = placed.detail < 3;
  return <StudioNodeFrame {...placed} name={name} toggles={placed.node.children.length > 0 && (!small || placed.open)}>
    {/* The bot's own colour is the current one here: the border and the mark take it, and the text sets its ink. */}
    <div data-bot-color={color} className={cn("bot-identity size-full border border-current/55 bg-card", small ? "rounded-full" : "rounded-xl")}>
      {small
        ? <NodeFace onClick={onChoose} title={name} label={`${name}, ${word}`} className="gap-2 rounded-full px-4 hover:bg-ink/[0.06]">
          <span data-bot-color={color} aria-hidden className="bot-identity size-4 shrink-0 rounded-full bg-current" />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px]"><bdi>{name}</bdi></span>
          {dot}
        </NodeFace>
        : <NodeFace onClick={onChoose} title={name} className="gap-3 rounded-xl px-5 hover:bg-ink/[0.06]">
          <BotAvatar bot={show?.avatar ?? { id, name, color }} label="" size={40} surface="map" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium leading-[18px]"><bdi>{name}</bdi></span>
            <span className={cn("flex items-center gap-1.5 text-ink-secondary", NODE_NOTE)}>{dot}<span className="truncate">{word}</span></span>
            {line && <span className={cn("block truncate text-ink-tertiary", NODE_NOTE)}><bdi>{line}</bdi></span>}
          </span>
        </NodeFace>}
    </div>
  </StudioNodeFrame>;
}
