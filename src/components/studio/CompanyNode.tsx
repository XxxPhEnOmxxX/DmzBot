import { Building2 } from "lucide-react";
import { t } from "@/lib/i18n";
import { BranchNote } from "./BranchNote";
import { NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

export function CompanyNode({ bots, needing, onChoose, ...placed }: PlacedNode & { bots: number; needing: number; onChoose: () => void }) {
  const name = placed.node.name || t("studio.organization");
  return <StudioNodeFrame {...placed} name={name} toggles={false}>
    <NodeFace onClick={onChoose} title={name} className="gap-3 rounded-xl border border-hairline bg-raised px-4 hover:bg-raised-hover group-data-[computer-dropping=true]/node:ring-2 group-data-[computer-dropping=true]/node:ring-accent">
      <Building2 size={16} aria-hidden className="shrink-0 text-ink-secondary" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] font-semibold leading-6 tracking-[-0.01em]"><bdi>{name}</bdi></span>
        <BranchNote bots={bots} needing={needing} />
      </span>
    </NodeFace>
  </StudioNodeFrame>;
}
