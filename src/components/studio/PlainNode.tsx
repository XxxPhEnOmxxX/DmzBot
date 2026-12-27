import { NodeFace, StudioNodeFrame, type PlacedNode } from "./StudioNodeFrame";

/** A kind this version of the app does not know: its name, and its branch. */
export function PlainNode({ onChoose, ...placed }: PlacedNode & { onChoose: () => void }) {
  const { name } = placed.node;
  return <StudioNodeFrame {...placed} name={name}>
    <NodeFace onClick={onChoose} title={name} className="rounded-xl border border-hairline px-5 hover:bg-ink/[0.06]">
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px]"><bdi>{name}</bdi></span>
    </NodeFace>
  </StudioNodeFrame>;
}
