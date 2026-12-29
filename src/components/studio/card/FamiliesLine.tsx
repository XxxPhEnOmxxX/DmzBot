import type { StudioView } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import type { Family } from "@/lib/studio/config/open-nodes";
import { CODES } from "@/lib/studio/config/open-tree";
import { namesIn } from "@/lib/studio/tree";
import { familyLook } from "../families";
import { useCard } from "./card-hold";

/** What the bot has, which lives in nodes of its own and never here: each opens its node. An empty one shows only to who
 * may put something in it. */
export function FamiliesLine({ view }: { view: StudioView }) {
  const { node, config, who } = useCard();
  if (view.nodes.find(({ id }) => id === node)?.items) return <p className="px-3 py-2 text-[12px] leading-4 text-ink-secondary">{t("studio.withheld")}</p>;
  const mine = namesIn(view).filter(({ holder }) => holder === node);
  // A bot's channels are not items of the reading: they are the lines to it.
  const lines = view.links.filter((link) => link.to === node && link.kind === "channel").length;
  const counts = (Object.keys(CODES) as Family[]).map((family) => ({ family, count: family === "channels" ? lines : mine.filter((item) => CODES[family].includes(item.family)).length }));
  const shown = counts.filter(({ family, count }) => count > 0 || (who.edits && family !== "links" && family !== "channels"));
  if (!shown.length) return null;
  return <div data-card-families role="group" aria-label={t("studio.card.has")} className="flex flex-wrap gap-1.5 px-3 py-2">
    {shown.map(({ family, count }) => {
      const { Icon, name } = familyLook(CODES[family][0]!);
      return <button key={family} type="button" onClick={() => config.nodes.open(node, family)} className="flex items-center gap-1.5 rounded-full border border-hairline px-2.5 py-1 text-[13px] leading-[18px] hover:bg-ink/[0.06] touch:py-2.5">
        <Icon size={14} aria-hidden className="shrink-0 text-ink-secondary" />{`${name} · ${count}`}
      </button>;
    })}
  </div>;
}
