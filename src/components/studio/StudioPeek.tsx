import { t } from "@/lib/i18n";
import { FAMILY, WITHHELD, type StudioTree, type TreeNode } from "@/lib/studio/tree";
import { familyLook } from "./families";

/** What a closed bot has, by kind, under the bot in focus: in Simple, the only place that tells it. */
export function StudioPeek({ id, tree, node }: { id: string; tree: StudioTree; node: TreeNode }) {
  const has = tree.nodes.get(node.key)!.children.map((key) => tree.nodes.get(key)!).filter(({ kind }) => kind === FAMILY || kind === WITHHELD);
  if (!has.length) return null;
  return <div id={id} data-studio-peek className="pointer-events-none absolute start-0 top-full z-10 mt-1.5 flex w-[248px] flex-wrap gap-x-3 gap-y-1 rounded-xl border border-hairline bg-menu px-3 py-2 shadow-lg motion-safe:animate-fade-in">
    {has.map(({ key, kind, name, missing, count, children }) => {
      const { Icon, name: label } = familyLook(name);
      return <span key={key} className="flex items-center gap-1.5 text-[12px] leading-5 text-ink-secondary">
        {kind === WITHHELD ? t("studio.withheld") : <>
          <Icon size={12} aria-hidden />
          <span>{label}</span>
          <span className="tabular-nums text-ink">{missing ? t("studio.missing") : count ?? children.length}</span>
        </>}
      </span>;
    })}
  </div>;
}
