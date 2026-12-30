import { Fragment, useContext } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { StudioView } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import type { Family } from "@/lib/studio/config/open-nodes";
import { CODES } from "@/lib/studio/config/open-tree";
import { namesIn } from "@/lib/studio/tree";
import { familyLook } from "../families";
import { useCard } from "./card-hold";
import { CardPageContext } from "./card-page";

/** What the bot has, which lives in nodes of its own and never here: each opens its node. An empty one shows only to who
 * may put something in it. Where what the bot has is not told, the memory alone is offered, for the person's own notes. */
export function FamiliesLine({ view }: { view: StudioView }) {
  const { bot, node, config, who } = useCard(), page = useContext(CardPageContext);
  const withheld = Boolean(view.nodes.find(({ id }) => id === node)?.items);
  const mine = namesIn(view).filter(({ holder }) => holder === node);
  // A bot's channels are not items of the reading: they are the lines to it.
  const lines = view.links.filter((link) => link.to === node && link.kind === "channel").length;
  const counts = (Object.keys(CODES) as Family[]).map((family) => ({ family, count: family === "channels" ? lines : mine.filter((item) => CODES[family].includes(item.family)).length }));
  // One's own bot on no channel yet still has where to create its first.
  const creates = view.nodes.find(({ id }) => id === node)?.can.some(({ op, allowed }) => op === "add_channel" && allowed) ?? false;
  const offered = (family: Family) => (family === "channels" ? creates : who.edits && family !== "links");
  const shown = counts.filter(({ family, count }) => (withheld ? family === "memory" && bot.memoryEnabled !== false : count > 0 || offered(family)));
  const note = withheld && <p className="px-3 py-2 text-[12px] leading-4 text-ink-secondary">{t("studio.withheld")}</p>;
  if (!shown.length) return note || null;
  const label = (name: string, count: number) => (withheld ? name : `${name} · ${count}`);
  const list = page ? <div data-card-families role="group" aria-label={t("studio.card.has")} className="border-y border-hairline">
    {shown.map(({ family, count }) => {
      const { Icon, name } = familyLook(CODES[family][0]!), open = page.open === family, Arrow = open ? ChevronDown : ChevronRight;
      return <Fragment key={family}>
        <button type="button" aria-expanded={open} onClick={() => config.nodes.open(node, open ? "card" : family)} className="flex min-h-11 w-full items-center gap-2 px-3 text-start text-[14px] leading-5 hover:bg-ink/[0.06]">
          <Icon size={16} aria-hidden className="shrink-0 text-ink-secondary" /><span className="min-w-0 flex-1 truncate">{label(name, count)}</span><Arrow size={16} aria-hidden className={`shrink-0 text-ink-secondary ${open ? "" : "rtl:-scale-x-100"}`} />
        </button>
        {open && <div data-card-family={family} className="border-t border-hairline">{page.inside(family)}</div>}
      </Fragment>;
    })}
  </div> : <div data-card-families role="group" aria-label={t("studio.card.has")} className="flex flex-wrap gap-1.5 px-3 py-2">
    {shown.map(({ family, count }) => {
      const { Icon, name } = familyLook(CODES[family][0]!);
      return <button key={family} type="button" onClick={() => config.nodes.open(node, family)} className="flex items-center gap-1.5 rounded-full border border-hairline px-2.5 py-1 text-[13px] leading-[18px] hover:bg-ink/[0.06] touch:py-2.5">
        <Icon size={14} aria-hidden className="shrink-0 text-ink-secondary" />{label(name, count)}
      </button>;
    })}
  </div>;
  return <>{note}{list}</>;
}
