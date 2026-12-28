import { useState } from "react";
import { botCallVoice, GEMINI_LIVE_VOICE_OPTIONS, LIVE_VOICE_OPTIONS } from "../../../../shared/live-call";
import { useAdvancedMode } from "@/lib/interface-mode";
import { t } from "@/lib/i18n";
import { requestNotificationPermission } from "@/lib/notify";
import { useServerGrants } from "@/lib/use-permission";
import { useStoreSelector } from "@/state/store-select";
import { BotLiveVoiceSelect } from "../../BotLiveVoiceSelect";
import { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { CallService } from "../../bot-settings/VoiceSection";
import { VoiceSettings } from "../../VoiceSettings";
import { NodeModal } from "../open/NodeModal";
import { CardBlock, CardRow, CardSetting, CardSwitch } from "./CardRow";
import { useCard } from "./card-hold";

export function VoiceBlock() {
  const { bot, who, save, below } = useCard(), { patch } = useBotSettingsDerived(bot), advanced = useAdvancedMode(), providers = useServerGrants("providers.manage"), [open, setOpen] = useState(false);
  const live = useStoreSelector((state) => state.config?.live), shared = !bot.defaultBot, override = bot.liveOverride, provider = override?.provider ?? live?.provider, gemini = provider === "gemini";
  const picksLive = Boolean((override || live?.configured) && provider !== "fish" && provider !== "elevenlabs"), liveVoice = botCallVoice(bot.liveVoice, "", gemini);
  const setNotices = (notifications: boolean) => {
    if (notifications) void requestNotificationPermission();
    void save({ notifications }, { at: "notifications", said: t("common.saved") });
  };
  return <>
    <CardBlock id="voice" title={t("studio.card.voice")} rows={[
      <CardRow key="voice" id="voice" label={t("voice.title")} onEdit={who.edits ? () => setOpen(true) : undefined}
        value={[t(bot.voice ? "studio.card.voice.own" : "studio.card.voice.default"), ...(bot.voicePlaybackRate ? [`${bot.voicePlaybackRate}×`] : []), ...(bot.speakReplies ? [t("voice.readReplies")] : [])].join(" · ")} />,
      shared && picksLive && (who.manages ? <CardSetting key="live" id="live"><div className="text-[13px]"><BotLiveVoiceSelect bot={bot} gemini={gemini} onChange={(next) => patch({ liveVoice: next })} /><p className="mt-1 text-[12px] leading-4 text-ink-secondary">{t("call.live.voiceNext")}</p></div></CardSetting>
        : <CardRow key="live" id="live" label={t("voice.liveCall.title")} value={(gemini ? GEMINI_LIVE_VOICE_OPTIONS : LIVE_VOICE_OPTIONS).find(({ id }) => id === liveVoice)?.label ?? t("call.live.botVoiceDefault")} />),
      shared && (advanced || override !== undefined) && (who.manages && providers ? <CardSetting key="service" id="service"><div className="flex flex-col gap-2 text-[13px]"><CallService bot={bot} patch={patch} /></div></CardSetting>
        : <CardRow key="service" id="service" label={t("studio.card.service")} value={t(override ? `call.live.provider.${override.provider}` : "voice.liveCall.workspaceProvider")} />),
      who.edits ? <CardSwitch key="notifications" id="notifications" label={t("voice.notifications.title")} help={t("voice.notifications.help")} checked={bot.notifications} onChange={setNotices} />
        : <CardRow key="notifications" id="notifications" label={t("voice.notifications.title")} value={t(bot.notifications ? "botPanel.on" : "botPanel.off")} />,
    ]} />
    {open && <NodeModal onClose={() => setOpen(false)} steps={[{ title: t("voice.title"), body: <div className="[&_.bg-card]:bg-transparent [&_.bg-card]:p-0">
      <VoiceSettings bot={bot} onPatch={patch} workspaceConfigurationLocked={!providers} voiceNotes={who.setsUp} titled={false} />{below("voice")}
    </div> }]} />}
  </>;
}
