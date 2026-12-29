import type { Held } from "@/lib/studio/bot-state";
import { BranchNote } from "./BranchNote";
import { NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

/** A quiet label: the shaded area behind it (StudioTreeView) says what is in the unit. It has the
 * colour of that area, one 4% of ink for each unit it is in, and is opaque: the links pass behind its name. */
export function UnitNode({ bots, needing, held, onChoose, ...placed }: PlacedNode & { bots: number; needing: number; held?: Held; onChoose: () => void }) {
  const { name, level } = placed.node;
  return <StudioNodeFrame {...placed} name={name}>
    <NodeFace onClick={onChoose} title={name} className="relative rounded-xl px-5" style={{ backgroundColor: `color-mix(in srgb, var(--color-ink) ${((1 - 0.96 ** (level - 1)) * 100).toFixed(2)}%, var(--color-app))` }}>
      <span aria-hidden className="absolute inset-0 rounded-xl hover:bg-ink/[0.04]" />
      <span className="relative min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold leading-5"><bdi>{name}</bdi></span>
        <BranchNote bots={bots} needing={needing} held={held} />
      </span>
    </NodeFace>
  </StudioNodeFrame>;
}
