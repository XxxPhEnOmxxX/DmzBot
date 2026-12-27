import { InitialsAvatar } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { profileInitials } from "@/lib/profile-name";
import { NODE_NOTE, NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

export function PersonNode({ inactive, onChoose, ...placed }: PlacedNode & { inactive: boolean; onChoose: () => void }) {
  const { name, role } = placed.node;
  const part = inactive ? t("org.personOff") : role === "responsible" ? t("org.role.responsible") : role === "member" ? t("org.role.member") : null;
  return <StudioNodeFrame {...placed} name={name}>
    <NodeFace onClick={onChoose} title={name} className="gap-2 rounded-full bg-inset px-4 hover:bg-raised">
      <InitialsAvatar initials={profileInitials({ name })} size={26} fontSize={12} className="bg-control text-[12px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-4"><bdi>{name}</bdi></span>
        {part && <span className={cn("block truncate text-ink-secondary", NODE_NOTE)}>{part}</span>}
      </span>
    </NodeFace>
  </StudioNodeFrame>;
}
