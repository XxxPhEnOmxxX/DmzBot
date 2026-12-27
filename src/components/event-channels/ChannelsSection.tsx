import { Plus } from "lucide-react";

import type { ChannelView } from "../../../shared/event-channel-view";
import { StatusMark } from "@/components/automations/parts";
import { Switch } from "@/components/SettingsPrimitives";
import { cn } from "@/lib/cn";
import { channelStatus, channelWho, lastEventLine } from "@/lib/event-channels";
import { t } from "@/lib/i18n";
import { useMinuteTick } from "@/lib/minute-tick";
import { ChannelImport } from "./ChannelImport";

export interface ChannelsSectionProps {
  channels: readonly ChannelView[];
  status: "loading" | "ready" | "failed";
  openId?: string | null;
  botName: (id: string) => string;
  onRetry: () => void;
  onOpen: (id: string) => void;
  onSwitch: (channel: ChannelView) => void;
  /** None for a person who may not create one. */
  onNew?: () => void;
  onImported?: (channel: ChannelView) => void;
}

/** The entry channels, under the automations. With none, nothing at all for who may not create one. */
export function ChannelsSection({ channels, status, openId, botName, onRetry, onOpen, onSwitch, onNew, onImported }: ChannelsSectionProps) {
  useMinuteTick();
  if (!channels.length && status !== "failed" && !(onNew && status === "ready")) return null;
  return (
    <section data-event-channels="" aria-labelledby="event-channels-title" className="mt-8">
      <div className="mb-2 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1">
        <h2 id="event-channels-title" className="text-[13px] font-semibold text-ink-secondary">{t("eventChannels.title")}</h2>
        {onNew && <div className="flex min-w-0 flex-wrap items-start justify-end gap-2">
          {onImported && <ChannelImport botName={botName} onImported={onImported} />}
          <button type="button" onClick={onNew} className="ui-button ui-button-md"><Plus size={14} aria-hidden="true" />{t("eventChannels.edit.new")}</button>
        </div>}
      </div>
      {!channels.length && status === "ready" && <p className="px-1 text-[13px] text-ink-secondary">{t("eventChannels.edit.none")}</p>}
      {status === "failed" && (
        <p role="alert" className="mb-2 flex flex-wrap items-center gap-2 px-1 text-[13px] text-danger">
          {t("eventChannels.failed")}
          <button type="button" onClick={onRetry} className="ui-button ui-button-sm">{t("common.tryAgain")}</button>
        </p>
      )}
      {channels.length > 0 && (
        <ul aria-labelledby="event-channels-title" className="divide-y divide-hairline/30 overflow-hidden rounded-2xl border border-hairline/40 bg-card">
          {channels.map((channel) => {
            const shown = channelStatus(channel), running = channel.state === "on" || channel.state === "watching";
            return (
              <li key={channel.id} data-event-channel={channel.id} data-automation-status={shown.state} className={cn("relative flex items-start gap-3 px-4 py-3.5", openId === channel.id && "bg-raised/60")}>
                <span className="mt-[5px] flex shrink-0"><StatusMark status={{ state: shown.state }} /></span>
                <div className="min-w-0 flex-1">
                  <button type="button" dir="auto" onClick={() => onOpen(channel.id)} className="block max-w-full break-words text-start text-[15px] font-medium leading-snug text-ink after:absolute after:inset-0 hover:text-accent-text">{channel.name}</button>
                  <div className="mt-0.5 break-words text-[13px] text-ink">{channelWho(channel, botName)}</div>
                  <div className={cn("mt-0.5 text-[13px]", shown.state === "needs-you" ? "text-warning" : "text-ink-secondary")}>
                    {shown.reason ? `${shown.word}: ${shown.reason}` : [shown.word, lastEventLine(channel)].filter(Boolean).join(" · ")}
                  </div>
                </div>
                {channel.unconfirmed && <span data-automation-unconfirmed="" className="mt-0.5 shrink-0 text-[13px] font-medium text-warning">{t("automations.unconfirmed.short")}</span>}
                {channel.canChange && channel.state !== "draft" && (
                  <Switch checked={running} aria-label={t("automations.toggle", { name: channel.name })} onClick={() => onSwitch(channel)} className="relative z-10 mt-0.5" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
