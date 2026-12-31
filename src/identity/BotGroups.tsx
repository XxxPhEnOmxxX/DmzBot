// A bot's group on the screen (ADR 0014): the bots of one group on Settings → Groups, and the group of one bot in its
// panel. Putting a bot in a group, or opening it to the subgroups, gives people its shared conversations, so both say so
// and ask first. What may be moved comes from the server (`movable`), which also refuses the rest.
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DataList } from "@/components/DataList";
import { Select } from "@/components/Select";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { loadGains, loadOrg, orgErrorText, setBotUnit, setCoordinator } from "@/lib/org-api";
import { useOrgChanges } from "@/lib/org-events";
import { useCan } from "@/lib/use-permission";
import type { OrgBot, OrgUnitView, OrgView } from "../../shared/org";

const button = "ui-button ui-button-md rounded-full";

/** What the question before a move says: who will read the bot, and by name what of the company the bot gets. */
const moveBody = (bot: string, gains: readonly string[]) => (
  <>
    {t("org.bots.readBody")}
    {gains.length > 0 && <span className="mt-2 block break-words text-ink">{t("org.bots.gains", { bot, resources: gains.join(", ") })}</span>}
  </>
);

/** One move at a time; `dialog` is the question asked before one that gives access. */
function useBotMoves(onMoved: () => Promise<void>): { move(bot: OrgBot, unit: OrgUnitView | null, subgroups?: boolean): void; busy: boolean; error: string | null; dialog: ReactNode } {
  const [asking, setAsking] = useState<{ bot: OrgBot; unit: OrgUnitView; subgroups?: boolean; gains: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (bot: OrgBot, unitId: string | null, subgroups?: boolean) => {
    setBusy(true);
    setError(null);
    const result = await setBotUnit(bot.id, unitId, subgroups);
    if (result.ok) await onMoved(); else setError(orgErrorText(result.refusal));
    setBusy(false);
  };
  /** A question that could not name what the move brings is not asked. */
  const ask = async (bot: OrgBot, unit: OrgUnitView, subgroups?: boolean) => {
    setBusy(true);
    setError(null);
    const result = await loadGains(unit.id, bot.id);
    if (result.ok) setAsking({ bot, unit, subgroups, gains: result.data.gains }); else setError(orgErrorText(result.refusal));
    setBusy(false);
  };
  return {
    busy,
    error,
    move(bot, unit, subgroups) {
      if (unit && (unit.id !== bot.unitId || (subgroups && !bot.subgroups))) void ask(bot, unit, subgroups);
      else void send(bot, unit?.id ?? null, subgroups);
    },
    dialog: <ConfirmDialog open={asking !== null} tone="neutral"
      title={t("org.bots.readTitle", { bot: asking?.bot.name ?? "", group: asking?.unit.name ?? "" })}
      body={moveBody(asking?.bot.name ?? "", asking?.gains ?? [])} confirmLabel={t("org.bots.confirm")}
      onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); void send(asking!.bot, asking!.unit.id, asking!.subgroups); }} />,
  };
}

/** The bot of the group that reaches it and the groups below; only its own bots can be it. */
export function GroupCoordinator({ view, unit, onChanged }: { view: OrgView; unit: OrgUnitView; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const here = view.movable?.filter((bot) => bot.unitId === unit.id) ?? [];
  if (!(unit.manages || view.structure) || !here.length) return null;
  const choose = async (botId: string) => {
    setBusy(true);
    setError(null);
    const result = await setCoordinator(unit.id, botId || null);
    if (result.ok) await onChanged(); else setError(orgErrorText(result.refusal));
    setBusy(false);
  };
  return (
    <SettingsGroup block="group-coordinator" footnote={t("org.coordinatorHint")}>
      {error && <p role="alert" className="px-4 text-[13px] text-danger">{error}</p>}
      <SettingsRows>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <span className="text-[13px] text-ink">{t("org.coordinator")}</span>
          <Select aria-label={t("org.coordinator")} value={unit.coordinatorId ?? ""} disabled={busy} onChange={(event) => void choose(event.target.value)}>
            <option value="">{t("org.coordinatorNone")}</option>
            {here.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
          </Select>
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}

/** The bots of a group whoever reads manages; taking one out of every group is `bots.manage`'s alone. */
export function GroupBots({ view, unit, onChanged }: { view: OrgView; unit: OrgUnitView; onChanged: () => Promise<void> }) {
  const everyBot = useCan("bots.manage") === true;
  const [adding, setAdding] = useState("");
  const moves = useBotMoves(async () => { setAdding(""); await onChanged(); });
  if (!unit.manages || !view.movable) return null;
  const here = view.movable.filter((bot) => bot.unitId === unit.id), others = view.movable.filter((bot) => bot.unitId !== unit.id);
  const picked = others.find((bot) => bot.id === adding);
  return (
    <SettingsGroup label={t("org.bots.title")} block="group-bots">
      {moves.error && <p role="alert" className="px-4 text-[13px] text-danger">{moves.error}</p>}
      <SettingsRows>
        <DataList flush label={t("org.bots.title")} empty={t("org.bots.none")} rows={here.map((bot) => ({
          id: bot.id,
          title: bot.name,
          meta: bot.subgroups ? t("org.bots.subgroupsToo") : "",
          actions: everyBot && <button type="button" className={button} disabled={moves.busy} onClick={() => moves.move(bot, null)}>{t("org.remove", { name: bot.name })}</button>,
        }))} />
        {others.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <Select aria-label={t("org.bots.add")} value={adding} onChange={(event) => setAdding(event.target.value)}>
              <option value="">{t("org.bots.add")}</option>
              {others.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
            </Select>
            <button type="button" className={button} disabled={moves.busy || !picked} onClick={() => moves.move(picked!, unit)}>{t("org.bots.confirm")}</button>
          </div>
        )}
      </SettingsRows>
      {moves.dialog}
    </SettingsGroup>
  );
}

/** The group of a bot about to be created, for who manages every bot; the caller puts it there once it exists. */
export function NewBotGroup({ name, initial, onChange }: { name: string; initial?: string; onChange: (unitId: string | null) => void }) {
  const everyBot = useCan("bots.manage") === true;
  const [view, setView] = useState<OrgView | null>(null);
  const [chosen, setChosen] = useState(initial ?? "");
  const [asking, setAsking] = useState<{ unit: OrgUnitView; gains: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!everyBot) return;
    const result = await loadOrg();
    if (result.ok) setView(result.data);
  }, [everyBot]);
  useEffect(() => { void load(); }, [load]);
  useOrgChanges(() => void load());
  const choices = view?.units.filter((unit) => unit.manages) ?? [];
  if (!everyBot || !choices.length) return null;
  const choose = (unitId: string) => { setChosen(unitId); onChange(unitId || null); };
  const ask = async (unit: OrgUnitView) => {
    setError(null);
    const result = await loadGains(unit.id);
    if (result.ok) setAsking({ unit, gains: result.data.gains }); else setError(orgErrorText(result.refusal));
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-3">
      <span aria-hidden="true" className="text-[13px] text-ink">{t("org.bots.group")}</span>
      <Select aria-label={t("org.bots.group")} value={chosen} onChange={(event) => {
        const unit = choices.find((one) => one.id === event.target.value);
        if (unit) void ask(unit); else choose("");
      }}>
        <option value="">{t("org.bots.noGroup")}</option>
        {choices.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
      </Select>
      {error && <p role="alert" className="w-full text-[12px] text-danger">{error}</p>}
      <ConfirmDialog open={asking !== null} tone="neutral" layer="z-[80]"
        title={t("org.bots.readTitle", { bot: name, group: asking?.unit.name ?? "" })} body={moveBody(name, asking?.gains ?? [])} confirmLabel={t("org.bots.confirm")}
        onCancel={() => setAsking(null)} onConfirm={() => { choose(asking!.unit.id); setAsking(null); }} />
    </div>
  );
}

/** The group of one bot, in its panel; nothing for a bot the person may not move, or where there are no groups. */
export function BotGroup({ botId }: { botId: string }) {
  const everyBot = useCan("bots.manage") === true;
  const [view, setView] = useState<OrgView | null>(null);
  const load = useCallback(async () => {
    const result = await loadOrg();
    if (result.ok) setView(result.data);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useOrgChanges(() => void load());
  const moves = useBotMoves(load);
  const bot = view?.movable?.find((one) => one.id === botId);
  const choices = view?.units.filter((unit) => unit.manages) ?? [];
  if (!bot || !choices.length) return null;
  const current = view!.units.find((unit) => unit.id === bot.unitId);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-hairline/40 bg-card p-4" data-bot-group>
      <span aria-hidden="true" className="text-[13px] font-medium text-ink">{t("org.bots.group")}</span>
      <Select variant="field" size="md" className="w-full" aria-label={t("org.bots.group")} value={bot.unitId ?? ""} disabled={moves.busy}
        onChange={(event) => moves.move(bot, choices.find((unit) => unit.id === event.target.value) ?? null)}>
        {(everyBot || !bot.unitId) && <option value="">{t("org.bots.noGroup")}</option>}
        {choices.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
      </Select>
      {current && view!.units.some((unit) => unit.parentId === current.id) && (
        <label className="flex min-h-11 items-center gap-2 text-[13px] text-ink sm:min-h-7">
          <input type="checkbox" checked={bot.subgroups === true} disabled={moves.busy} onChange={(event) => moves.move(bot, current, event.target.checked)} />
          {t("org.bots.subgroups")}
        </label>
      )}
      {moves.error && <p role="alert" className="text-[12px] text-danger">{moves.error}</p>}
      {moves.dialog}
    </div>
  );
}
