import { useEffect, useRef, useState } from "react";
import { askMandate, MandateLine } from "@/components/mandate/MandateDialog";
import { Pause, Pencil, Play, Trash2, Workflow, X } from "lucide-react";

import type { ChannelLack, ChannelTarget, ChannelView } from "../../../shared/event-channel-view";
import { StatusMark } from "@/components/automations/parts";
import { UnconfirmedNotice } from "@/components/automations/UnconfirmedNotice";
import { cn } from "@/lib/cn";
import { channelNotes, channelStatus, channelWho, lackText, lastEventLine } from "@/lib/event-channels";
import { t } from "@/lib/i18n";
import { useMinuteTick } from "@/lib/minute-tick";
import { CallSecret } from "./CallSecret";
import { ChannelAddress } from "./ChannelAddress";
import { ChannelConfirm } from "./ChannelConfirm";
import { ChannelExport } from "./ChannelExport";
import { ChannelIgnored } from "./ChannelIgnored";
import { ChannelImport } from "./ChannelImport";
import { ChannelTrail } from "./ChannelTrail";
import { useChannelChange } from "./use-channel-change";

export interface ChannelPanelProps {
  channel: ChannelView;
  advanced: boolean;
  /** Whether the server gives this person the flow as a file. */
  mayExport: boolean;
  botName: (id: string) => string;
  /** What the list's switch asked for and the server had a question about: asked again here, once. */
  asked?: ChannelTarget | null;
  onAsked?: () => void;
  onChanged: () => void;
  onClose: () => void;
  /** Opens the flow, to change it or only to look. */
  onFlow: () => void;
  onOpenRequest?: (request: ChannelView["requests"][number]) => void;
}

/** One entry channel: its state, its address, what is worth knowing and what can be done to it. */
export function ChannelPanel({ channel, advanced, mayExport, botName, asked, onAsked, onChanged, onClose, onFlow, onOpenRequest }: ChannelPanelProps) {
  useMinuteTick();
  const { busy, error, lacks, confirming, pressed, run, confirm, cancel } = useChannelChange(channel.id, onChanged);
  const { state, revision, source, canChange, day } = channel, status = channelStatus(channel), notes = channelNotes(channel), lastEvent = lastEventLine(channel);
  const withHistory = state !== "draft";
  const [target, setTarget] = useState<ChannelTarget>("on");
  const turn = async (to: ChannelTarget) => { if (to !== "paused" && !(await askMandate(channel.id, channel.name))) return; setTarget(to); run({ method: "POST", path: "/state", asks: { to, revision }, ...(to === "on" || to === "watching" ? { confirmLabel: t(`eventChannels.confirm.${to}`) } : {}) }); };
  useEffect(() => { if (asked) { onAsked?.(); void turn(asked); } }, [asked]);
  const [erased, setErased] = useState(0);
  const remove = (what: "channel" | "history") => run({ onAnswer: () => setErased((times) => times + 1), method: "DELETE", path: "", asks: { what, revision }, danger: true, confirmLabel: t(what === "channel" ? "eventChannels.confirm.delete" : "eventChannels.confirm.history") });
  const panel = useRef<HTMLElement>(null);
  // The button pressed was disabled meanwhile, which drops the keyboard's place, and the change may have removed it.
  useEffect(() => {
    const from = pressed.current;
    if (busy || confirming || !from) return;
    pressed.current = null;
    if (document.activeElement === document.body) (from.isConnected ? from : panel.current)?.focus();
  }, [busy, confirming]);
  const reasons = (lacks: readonly ChannelLack[]) => [...new Set(lacks.map((lack) => lackText(lack, botName)))];

  return (
    <aside ref={panel} tabIndex={-1} data-event-channel-panel={channel.id} aria-label={t("eventChannels.panel")} className="flex outline-none h-full w-[min(380px,100vw)] shrink-0 flex-col border-s border-hairline/40 bg-panel">
      <div className="flex items-start gap-3 border-b border-hairline/40 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 dir="auto" className="break-words text-[15px] font-semibold leading-snug text-ink">{channel.name}</h2>
          <p className="mt-0.5 break-words text-[13px] text-ink-secondary">{channelWho(channel, botName)}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t("automations.panel.close")} className="ui-icon-button ui-button-ghost"><X size={16} aria-hidden="true" /></button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <div className="space-y-1 text-[13px]">
          <p className="flex flex-wrap items-center gap-2">
            <StatusMark status={{ state: status.state }} />
            <span className={cn("font-medium", status.state === "needs-you" ? "text-warning" : "text-ink")}>{status.word}</span>
            {status.reason && <span className="min-w-0 text-ink-secondary">{status.reason}</span>}
          </p>
          {!channel.canRead && <p className="text-ink-secondary">{t("eventChannels.logHidden")}</p>}
          {lastEvent && <p className="text-ink-secondary first-letter:uppercase">{lastEvent}</p>}
          {onOpenRequest && channel.requests.map((request) => (
            <button key={request.id} type="button" onClick={() => onOpenRequest(request)} className="ui-button ui-button-sm">{t("eventChannels.openRequest")}</button>
          ))}
        </div>

        {channel.unconfirmed && <UnconfirmedNotice id={channel.id} seen={revision} onConfirmed={onChanged} />}
        <button type="button" onClick={onFlow} className="ui-button ui-button-md">{canChange ? <Pencil size={14} aria-hidden="true" /> : <Workflow size={14} aria-hidden="true" />}{t(canChange ? "eventChannels.edit.open" : "eventChannels.edit.look")}</button>

        {(mayExport || canChange) && <div className="flex flex-wrap items-start gap-2">
          {mayExport && <ChannelExport channel={channel} onChanged={onChanged} />}
          {canChange && <ChannelImport channel={channel} botName={botName} onImported={onChanged} />}
        </div>}

        {source.everyMinutes !== undefined && <p className="text-[13px] text-ink">{t("eventChannels.asks", { minutes: source.everyMinutes })}</p>}
        <CallSecret channel={channel} onChanged={onChanged} />
        {source.mode === "webhook" && canChange && <ChannelAddress key={channel.id} channel={channel} busy={busy} run={run} />}

        {notes.length > 0 && <ul className="space-y-2">{notes.map(({ id, text }) => (
          <li key={id} data-channel-note={id} className="text-[13px] text-ink">
            <span className="block">{text}</span>
            {id === "sample" && canChange && <button type="button" disabled={busy} onClick={() => run({ method: "DELETE", path: "/samples" })} className="ui-button ui-button-sm ui-button-ghost -ms-2.5 mt-1">{t("eventChannels.sample.delete")}</button>}
          </li>
        ))}</ul>}

        {advanced && day && <p className="text-[13px] tabular-nums text-ink-secondary">{t("eventChannels.day", { woke: day.woke, wouldWake: day.wouldWake, ignored: day.ignored, held: day.held })}</p>}
        {withHistory && channel.canRead && <ChannelIgnored key={`${channel.id} ignored ${erased}`} channelId={channel.id} log={channel.log} />}
        {advanced && channel.log && channel.canRead && <ChannelTrail key={`${channel.id} log ${erased}`} channelId={channel.id} />}
      </div>

      {(error || lacks.length > 0) && (
        <div role="alert" className="max-h-[40%] shrink-0 overflow-y-auto border-t border-hairline/40 px-5 py-3 text-[13px]">
          {error && <p className="text-danger">{error}</p>}
          {lacks.length > 0 && <>
            <p className="font-medium text-ink">{t(target === "watching" ? "eventChannels.lacks.watching" : "eventChannels.lacks")}</p>
            <ul className="mt-1 list-disc space-y-0.5 ps-4 text-ink">{reasons(lacks).map((text) => <li key={text} className="break-words">{text}</li>)}</ul>
          </>}
        </div>
      )}
      <div className="px-5 pb-2"><MandateLine id={channel.id} name={channel.name} /></div>
      {canChange && (
        <div className="flex shrink-0 flex-wrap gap-2 border-t border-hairline/40 px-5 py-3.5">
          {(state === "draft" || state === "watching") && <button type="button" disabled={busy} onClick={() => turn("on")} className="ui-button ui-button-md ui-button-primary"><Play size={14} aria-hidden="true" />{t("eventChannels.turnOn")}</button>}
          {state === "paused" && <button type="button" disabled={busy} onClick={() => turn(channel.wasOn ? "on" : "watching")} className="ui-button ui-button-md ui-button-primary"><Play size={14} aria-hidden="true" />{t("automations.resume")}</button>}
          {(state === "on" || state === "watching") && <button type="button" disabled={busy} onClick={() => turn("paused")} className="ui-button ui-button-md"><Pause size={14} aria-hidden="true" />{t("automations.pause")}</button>}
          {(state === "draft" || state === "on") && <button type="button" disabled={busy} onClick={() => turn("watching")} className="ui-button ui-button-md">{t("eventChannels.watch")}</button>}
          <div className={cn("flex flex-wrap gap-2", withHistory && "-ms-3 w-full")}>
            {withHistory && <button type="button" disabled={busy} onClick={() => remove("history")} className="ui-button ui-button-md ui-button-ghost">{t("eventChannels.deleteHistory")}</button>}
            <button type="button" disabled={busy} onClick={() => remove("channel")} className="ui-button ui-button-md ui-button-ghost text-danger"><Trash2 size={14} aria-hidden="true" />{t("eventChannels.delete")}</button>
          </div>
        </div>
      )}
      <ChannelConfirm asked={confirming?.confirmation ?? null} without={confirming ? reasons(confirming.leftOut) : []} name={channel.name} danger={confirming?.change.danger} confirmLabel={confirming?.change.confirmLabel ?? t("eventChannels.turnOn")} busy={busy} onCancel={cancel} onConfirm={confirm} />
    </aside>
  );
}
