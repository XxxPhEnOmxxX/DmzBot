// Whom a group's blocked work goes to and how it gives out demands (2026-12-27-81), in the group's node. The server sends
// `work` to who manages the group, and none with the single line off: without it there is nothing to draw.
import { useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { t } from "@/lib/i18n";
import type { GroupWorkPick, GroupWorkType, OrgBot, OrgUnitView, OrgView } from "../../../../shared/org";
import type { WorkOperation } from "@/lib/studio/change-api";
import { Select } from "../../Select";
import { NodeModal } from "../open/NodeModal";
import { useNodeChanges } from "../open/use-node-changes";

const NONE = "none";

export function ResourceBotRows({ view, unit, hold, reload }: { view: OrgView; unit: OrgUnitView; hold: () => () => void; reload: () => void }) {
  const { change, under, busy } = useNodeChanges<WorkOperation>({ hold, changed: reload, saved: t("studio.resourceBot.saved") });
  const [typing, setTyping] = useState(false);
  const { work } = unit;
  if (!work) return null;
  const below = new Set([unit.id]);
  for (let added = true; added;) {
    added = false;
    for (const one of view.units) if (one.parentId !== null && below.has(one.parentId) && !below.has(one.id)) { below.add(one.id); added = true; }
  }
  const bots = view.movable?.filter((bot) => bot.unitId !== null && below.has(bot.unitId)) ?? [];
  const set = (field: string, what: Omit<WorkOperation, "op" | "group">) => change(`work/${field}`, { op: "set_group_work", group: unit.id, ...what });
  const row = (field: string, label: string, control: ReactNode) => <div className="py-1.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] leading-[18px] text-ink">{label}</span>
      {control}
    </div>
    {under(`work/${field}`, label)}
  </div>;
  return <section className="p-3">
    <h3 className="text-[12px] font-semibold leading-4 text-ink-secondary">{t("studio.resourceBot.title")}</h3>
    {!work.resource && <p className="mt-1 text-[13px] leading-[18px] text-warning">{t("studio.resourceBot.missing")}</p>}
    {row("bot", t("studio.resourceBot.bot"), <Select size="sm" aria-label={t("studio.resourceBot.bot")} value={work.bot ?? NONE} disabled={busy} onChange={(event) => set("bot", { bot: event.target.value })}>
      <option value={NONE}>{t("studio.resourceBot.botAbove")}</option>
      {bots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
    </Select>)}
    {row("person", t("studio.resourceBot.person"), <Select size="sm" aria-label={t("studio.resourceBot.person")} value={work.person ?? NONE} disabled={busy} onChange={(event) => set("person", { person: event.target.value })}>
      <option value={NONE}>{t("studio.resourceBot.personAnswers")}</option>
      {view.candidates?.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
    </Select>)}
    {row("pick", t("studio.resourceBot.pick"), <Select size="sm" aria-label={t("studio.resourceBot.pick")} value={work.pick} disabled={busy} onChange={(event) => set("pick", { pick: event.target.value as GroupWorkPick })}>
      <option value="load">{t("studio.resourceBot.pick.load")}</option>
      <option value="order">{t("studio.resourceBot.pick.order")}</option>
      <option value="type">{t("studio.resourceBot.pick.type")}</option>
    </Select>)}
    {work.pick === "type" && <>
      <button type="button" className="ui-button ui-button-sm mt-1" disabled={busy} onClick={() => setTyping(true)}>{t("studio.resourceBot.types")}</button>
      {under("work/types", t("studio.resourceBot.types"))}
    </>}
    {typing && <TypesModal types={work.types} bots={bots} onClose={() => setTyping(false)} onSave={(types) => { setTyping(false); set("types", { types }); }} />}
  </section>;
}

function TypesModal({ types, bots, onSave, onClose }: { types: readonly GroupWorkType[]; bots: readonly OrgBot[]; onSave: (types: GroupWorkType[]) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<GroupWorkType[]>(() => types.map((one) => ({ type: one.type, bots: [...one.bots] }))), [name, setName] = useState("");
  const add = () => {
    const type = name.trim();
    if (!type || draft.some((one) => one.type.toLocaleLowerCase() === type.toLocaleLowerCase())) return;
    setDraft([...draft, { type, bots: [] }]);
    setName("");
  };
  const toggle = (type: string, bot: string, on: boolean) => setDraft(draft.map((one) => (one.type === type ? { ...one, bots: on ? [...one.bots, bot] : one.bots.filter((id) => id !== bot) } : one)));
  return <NodeModal onClose={onClose} steps={[{
    title: t("studio.resourceBot.types"),
    body: <>
      {draft.map((one) => <fieldset key={one.type} className="mb-3">
        <legend className="flex w-full items-center justify-between gap-2 text-[13px] font-semibold"><bdi>{one.type}</bdi>
          <button type="button" aria-label={t("studio.resourceBot.removeType", { type: one.type })} title={t("studio.resourceBot.removeType", { type: one.type })} onClick={() => setDraft(draft.filter((other) => other !== one))} className="flex size-8 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] touch:size-10"><Trash2 size={14} aria-hidden /></button>
        </legend>
        {bots.map((bot) => <label key={bot.id} className="flex items-center gap-2 py-1 text-[13px]">
          <input type="checkbox" aria-label={t("studio.resourceBot.typeBot", { bot: bot.name, type: one.type })} checked={one.bots.includes(bot.id)} onChange={(event) => toggle(one.type, bot.id, event.target.checked)} />
          <bdi>{bot.name}</bdi>
        </label>)}
      </fieldset>)}
      <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); add(); }}>
        <input type="text" aria-label={t("studio.resourceBot.newType")} placeholder={t("studio.resourceBot.newType")} value={name} maxLength={40} onChange={(event) => setName(event.target.value)} className="min-w-0 flex-1 rounded-md border border-ink/50 bg-inset px-3 py-1.5 text-[13px] outline-none focus:border-accent-border" />
        <button type="submit" className="ui-button ui-button-sm" disabled={!name.trim()}>{t("studio.resourceBot.addType")}</button>
      </form>
    </>,
    // A type with no bot is not sent: the server takes each with one or more.
    foot: <>
      <button type="button" className="ui-button ui-button-sm" onClick={onClose}>{t("common.cancel")}</button>
      <button type="button" className="ui-button ui-button-sm ui-button-primary" onClick={() => onSave(draft.filter((one) => one.bots.length > 0))}>{t("common.save")}</button>
    </>,
  }]} />;
}
