import { InitialsAvatar } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { profileInitials } from "@/lib/profile-name";
import { personNote } from "./person-words";
import { NODE_NOTE, NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

export function PersonNode({ state, onChoose, ...placed }: PlacedNode & { state?: string; onChoose: () => void }) {
  const { name, role } = placed.node;
  const part = personNote(state, role);
  return <StudioNodeFrame {...placed} name={name}>
    <NodeFace onClick={onChoose} title={name} className="gap-2 rounded-full bg-inset px-4 hover:bg-raised">
      <InitialsAvatar initials={profileInitials({ name })} size={26} fontSize={12} className="bg-control text-[12px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-4"><bdi>{name}</bdi></span>
        {part && <span title={part} className={cn("block truncate text-ink-secondary", NODE_NOTE)}>{part}</span>}
      </span>
    </NodeFace>
  </StudioNodeFrame>;
}
