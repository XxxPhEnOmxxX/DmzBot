import { Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { howManyPeople } from "./person-words";
import { NODE_NOTE, NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

/** The people no unit shows, in one node: a label like a unit's, without its area. */
export function PeopleNode({ onChoose, ...placed }: PlacedNode & { onChoose: () => void }) {
  const { name, children } = placed.node;
  return <StudioNodeFrame {...placed} name={name}>
    <NodeFace onClick={onChoose} title={name} className="gap-2.5 rounded-xl px-4 hover:bg-ink/[0.06]">
      <Users size={16} aria-hidden className="shrink-0 text-ink-secondary" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-4"><bdi>{name}</bdi></span>
        <span className={cn("block truncate tabular-nums text-ink-secondary", NODE_NOTE)}>{howManyPeople(children.length)}</span>
      </span>
    </NodeFace>
  </StudioNodeFrame>;
}
