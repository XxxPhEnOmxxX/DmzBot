// The triggers of one bot's link to a channel (2026-12-27-99, P17). What is listed is what the channels' answer brought
// for this person: nothing is asked of the server about triggers until one of the controls it was given is used.
import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { codeText } from "@/lib/automation-activity";
import { triggerWaits, triggerWhen } from "@/lib/channel-triggers";
import { intlLocale, t } from "@/lib/i18n";
import type { TriggerOperation } from "@/lib/studio/change-api";
import type { MessengerLinkView, MessengerTriggerView, MessengerView } from "../../../../shared/messengers";
import type { StudioView } from "../../../../shared/studio";
import { askMandate } from "../../mandate/MandateDialog";
import { NodeRow } from "../open/NodeRow";
import { TriggerForm } from "./TriggerForm";
import { useChannelChanges } from "./use-channel-changes";

export interface TriggerListProps {
  channel: MessengerView;
  link: MessengerLinkView;
  view: StudioView;
  hold: () => () => void;
  changed: () => void;
}

const SMALL = "ui-button ui-button-sm touch:min-h-10";

/** Why its work no longer speaks in a group, and since when; never the name of what was seen. */
function silence({ at, saw, all }: NonNullable<MessengerTriggerView["silent"]>): string {
  const said = { when: new Date(at).toLocaleString(intlLocale(), { dateStyle: "short", timeStyle: "short" }), why: t(`studio.channels.trigger.saw.${saw}`) };
  return t(all ? "studio.channels.trigger.silent.all" : "studio.channels.trigger.silent.some", said);
}

export function TriggerList({ channel, link, view, hold, changed }: TriggerListProps) {
  /** The one just taken over, whose new responsible is asked what it may do alone. */
  const taken = useRef<MessengerTriggerView | null>(null);
  const { change, under, busy } = useChannelChanges({
    hold,
    changed: () => {
      const one = taken.current;
      taken.current = null;
      if (one) void askMandate(one.id, one.name);
      changed();
    },
  });
  const [form, setForm] = useState<{ editing?: MessengerTriggerView } | null>(null);
  if (!("bot" in link.to)) return null;
  const adds = view.links.find(({ id }) => id === `channel-link:${link.id}`)?.can.some(({ op, allowed }) => op === "add_trigger" && allowed) ?? false;

  const send = (at: string, operation: TriggerOperation) => change(at, operation);
  const turn = async (one: MessengerTriggerView, on: boolean) => {
    taken.current = null;
    if (on && !(await askMandate(one.id, one.name))) return;
    send(`trigger:${one.id}`, { op: "turn_trigger", trigger: one.id, revision: one.revision, on });
  };

  return <section className="border-t border-hairline py-2" data-channel-section="triggers">
    <h4 className="px-3 text-[12px] font-semibold leading-4 text-ink-secondary">{t("studio.channels.trigger.title")}</h4>
    {!link.triggers.length && <p className="px-3 py-2 text-[13px] text-ink-secondary">{t("studio.channels.trigger.none")}</p>}
    <ul className="divide-y divide-hairline">{link.triggers.map((one) => {
      const running = one.state === "on" || one.state === "waiting", paused = one.state === "paused";
      const toggles = !paused && (running ? one.can.stop : one.can.change);
      const why = one.state === "waiting" ? triggerWaits(one.why) : paused ? codeText("automations.pausedReason", one.why) : undefined;
      return <NodeRow key={one.id} data-trigger={one.id} name={one.name}
        note={<>
          {triggerWhen({ view: one, channelName: channel.name, channelId: channel.id })}<br />
          {paused && why ? why : `${t(`studio.channels.trigger.state.${one.state}`)}${why ? `: ${why}` : ""}`}
          {one.day > 0 && ` · ${t(`studio.channels.trigger.day.${one.day === 1 ? "one" : "other"}`, { count: one.day })}`}
          {one.dropped > 0 && ` · ${t("studio.channels.trigger.dropped", { count: one.dropped })}`}
          {one.responsible !== null && <><br />{t("automations.channel.responsible", { name: one.responsible })}</>}
          {one.hiddenResponsible && <><br />{t("automations.channel.responsibleAPerson")}</>}
          {one.silent && <><br />{silence(one.silent)}</>}
        </>}
        toggle={toggles ? { on: running, busy, label: t(`studio.channels.trigger.${running ? "turnOffOf" : "turnOnOf"}`, { name: one.name }), onClick: () => void turn(one, !running) } : undefined}
        below={<>
          <p className="mt-2 flex flex-wrap gap-2 empty:hidden">
            {one.can.change && <button type="button" className={SMALL} aria-label={t("studio.channels.trigger.editOf", { name: one.name })} onClick={() => setForm({ editing: one })}>{t("studio.channels.trigger.edit")}</button>}
            {one.can.change && paused && <button type="button" className={SMALL} disabled={busy} aria-label={t("studio.channels.trigger.takeOf", { name: one.name })}
              onClick={() => { taken.current = one; send(`trigger:${one.id}`, { op: "take_trigger", trigger: one.id, revision: one.revision }); }}>{t("studio.channels.trigger.take")}</button>}
            {one.can.stop && <button type="button" className={SMALL} disabled={busy} aria-label={t("studio.channels.trigger.removeOf", { name: one.name })}
              onClick={() => { taken.current = null; send("trigger-removed", { op: "remove_trigger", trigger: one.id, revision: one.revision }); }}>{t("studio.channels.trigger.remove")}</button>}
          </p>
          {under(`trigger:${one.id}`, t("studio.channels.trigger.changing", { name: one.name }))}
        </>} />;
    })}</ul>
    <div className="px-3 empty:hidden">{under("trigger-removed", t("studio.channels.trigger.title"))}</div>
    {adds && <p className="px-3 pt-2"><button type="button" className={SMALL} onClick={() => setForm({})}><Plus size={14} aria-hidden />{t("studio.channels.trigger.add")}</button></p>}
    {form && <TriggerForm channel={channel} link={link} view={view} editing={form.editing} onClose={() => setForm(null)} onDone={() => { setForm(null); changed(); }} />}
  </section>;
}
