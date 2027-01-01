import { CircleAlert } from "lucide-react";
import { openBotSettings } from "@/components/bot-panel/panel-link";
import { useStoreDispatch } from "@/state/store-select";
import { t } from "@/lib/i18n";
import type { GroupRequest } from "@/lib/open-group";
import type { LocaleKey } from "@/locales";

const WAY = "relative rounded-sm font-medium text-accent-text hover:underline touch:before:absolute touch:before:-inset-3";

/** Each thing a group may lack, and where it is put right; without a place, it is only said. */
const MISSING: Readonly<Record<string, { said: LocaleKey; go?: { label: LocaleKey; block: GroupRequest["block"] | "resource" } }>> = {
  "no-bots": { said: "studio.assembly.noBots", go: { label: "studio.assembly.addBots", block: "group-bots" } },
  "no-coordinator": { said: "studio.assembly.noCoordinator", go: { label: "studio.assembly.chooseCoordinator", block: "group-coordinator" } },
  "no-resource": { said: "studio.assembly.noResource", go: { label: "studio.assembly.chooseResource", block: "resource" } },
};

/** A bot of the group missing a connection it asked for. */
export interface Unconnected { id: string; name: string }

/** Opens the bot's card, where it is connected. */
function OpenCard({ id }: { id: string }) {
  const dispatch = useStoreDispatch();
  return <button type="button" onClick={() => openBotSettings(dispatch, "overview", { botId: id })} className={WAY}>{t("studio.assembly.openCard")}</button>;
}

/** What a group being put together still lacks. It warns and stops nothing. A code this version does not know is passed over.
 * `told`: the words are above it already, so only the ways to put it right are here. `onResource` opens the group's node, where
 * its resource bot is chosen; without it that warning is words only. */
export function AssemblyNote({ missing, unconnected = [], told = false, onGo, onResource }: { missing: readonly string[]; unconnected?: readonly Unconnected[]; told?: boolean; onGo: (block: GroupRequest["block"]) => void; onResource?: () => void }) {
  const known = missing.flatMap((code) => {
    if (!Object.hasOwn(MISSING, code)) return [];
    const { said, go } = MISSING[code]!;
    return [{ code, said, go: go?.block === "resource" && !onResource ? undefined : go }];
  });
  if (!known.length && !unconnected.length) return null;
  const way = (go: NonNullable<(typeof known)[number]["go"]>) => <button type="button" onClick={() => (go.block === "resource" ? onResource?.() : onGo(go.block))} className={WAY}>{t(go.label)}</button>;
  if (told) return <div data-studio-missing className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] leading-[18px]">{known.map(({ code, go }) => go && <span key={code}>{way(go)}</span>)}{unconnected.map((bot) => <span key={bot.id} className="min-w-0 break-words"><bdi>{bot.name}</bdi>: <OpenCard id={bot.id} /></span>)}</div>;
  return <section data-studio-missing className="mt-3">
    <h3 className="text-[13px] font-medium leading-[18px] text-ink">{t("studio.assembly.missing")}</h3>
    <ul className="mt-1 space-y-1">
      {known.map(({ code, said, go }) => <li key={code} className="flex flex-wrap items-center gap-x-2 text-[13px] leading-[18px] text-ink-secondary">
        <CircleAlert size={14} aria-hidden className="shrink-0 text-warning" />
        <span className="min-w-0 break-words">{t(said)}</span>
        {go && way(go)}
      </li>)}
      {unconnected.map((bot) => <li key={bot.id} className="flex flex-wrap items-center gap-x-2 text-[13px] leading-[18px] text-ink-secondary">
        <CircleAlert size={14} aria-hidden className="shrink-0 text-warning" />
        <span className="min-w-0 break-words">{t("studio.assembly.noConnection", { bot: bot.name })}</span>
        <OpenCard id={bot.id} />
      </li>)}
    </ul>
  </section>;
}
