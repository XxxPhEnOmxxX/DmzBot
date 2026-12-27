import { BranchNote } from "./BranchNote";
import { NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

/** A quiet label: the shaded area behind it (StudioTreeView) says what is in the unit. */
export function UnitNode({ bots, needing, paused, onChoose, ...placed }: PlacedNode & { bots: number; needing: number; paused: boolean; onChoose: () => void }) {
  const { name } = placed.node;
  return <StudioNodeFrame {...placed} name={name}>
    <NodeFace onClick={onChoose} title={name} className="rounded-xl px-5 hover:bg-ink/[0.06]">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold leading-5"><bdi>{name}</bdi></span>
        <BranchNote bots={bots} needing={needing} paused={paused} />
      </span>
    </NodeFace>
  </StudioNodeFrame>;
}
