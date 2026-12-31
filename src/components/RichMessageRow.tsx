import { AppWindow, Crosshair, MessageSquare, Network } from "lucide-react";
import type { Message } from "@/state/store";
import { activeLocale, t } from "@/lib/i18n";
import { BurstCard } from "./BurstCard";
import { ConnectionAskCard } from "./ConnectionAskCard";
import { DraftBlockCard } from "./DraftBlockCard";
import { EmailDraftCard } from "./EmailDraftCard";
import { GoalRunRow } from "./GoalRunCard";
import { HelperKeySuggestion } from "./HelperKeySuggestion";
import { LazyAppMessage, LazyWidgetMessage } from "./lazy-overlays";
import { MessageBoundary } from "./MessageBoundary";
import { SettingsCard } from "./SettingsCard";

export function richRowKind(message: Message): Message["kind"] {
  // DmzBot's follow-up is text the model reads, drawn under its intro's card row (OptionsCardRow).
  if (message.helperFollowup) return "options";
  if (message.setupSuggestion || message.settingsCard || message.connectionAsk || message.emailDraft || message.draftBlock || (message.kind === "goal.run" && message.goalRun) || (message.kind === "burst" && message.burst)) return "widget";
  if (message.kind === "widget" && !message.widget) return "text";
  if (message.kind === "app" && !message.app) return "text";
  return message.kind;
}

/** `room`: shown to everyone in a room, view-only. */
export function RichMessageRow({ botId, botName, threadId, groupId, message, room }: { botId: string; botName: string; threadId?: string; groupId?: string; message: Message; room?: boolean }) {
  return (
    <MessageBoundary fallbackText={message.text ?? ""}>
      {message.emailDraft
        ? <EmailDraftCard threadId={threadId} message={message} viewOnly={room} />
        : message.draftBlock
        ? <DraftBlockCard botId={botId} threadId={threadId} message={message} viewOnly={room} />
        : message.settingsCard
        ? <SettingsCard message={message} />
        : message.connectionAsk
        ? <ConnectionAskCard message={message} />
        : message.setupSuggestion
        ? <HelperKeySuggestion threadId={threadId} message={message} />
        : message.kind === "burst" && message.burst
          ? <div className="flex justify-start"><BurstCard card={message.burst} /></div>
        : message.kind === "goal.run"
          ? <GoalRunRow botId={botId} threadId={threadId} message={message} />
          : message.kind === "app"
            ? <LazyAppMessage botId={botId} botName={botName} threadId={threadId} groupId={groupId} message={message} room={room} />
            : <LazyWidgetMessage botId={botId} threadId={threadId} message={message} viewOnly={room} />}
    </MessageBoundary>
  );
}

/** A page, an app or a widget a room member showed: the same row as in its own chat, view-only. */
export function RoomRichRow({ message, from, threadId, groupId }: { message: Message; from: NonNullable<Message["from"]>; threadId: string; groupId?: string }) {
  return (
    <div className="flex justify-start">
      <RichMessageRow botId={from.botId} botName={from.name} threadId={threadId} groupId={groupId} message={message} room />
    </div>
  );
}

export function UserLineNote({ message }: { message: Message }) {
  // A @devs message: its report's status ("Got it, we're looking", then "Fixed in 0.1.x").
  if (message.pointed?.length) {
    const pages = message.pointed.filter((part) => part.appId);
    const files = message.pointed.filter((part) => !part.appId);
    const label = [...(pages.length ? [t("chat.preview.pointedAt", { parts: pages.map((part) => part.label).join(", ") })] : []), ...files.map((part) => part.label)].join(" · ");
    const Icon = pages.length ? Crosshair : MessageSquare;
    return (
      <span data-pointed-note className="mt-1 flex min-w-0 items-center gap-1 text-[11px] text-ink-tertiary" title={label}>
        <Icon aria-hidden="true" size={11} className="shrink-0" />
        <bdi dir="auto" className="min-w-0 truncate">{label}</bdi>
      </span>
    );
  }
  if (message.fromApp?.title) {
    const label = t("app.sentFrom", { title: message.fromApp.title });
    return (
      <span data-sent-from-app={message.fromApp.messageId} className="mt-1 flex items-center gap-1 text-[11px] text-ink-tertiary" title={label}>
        <AppWindow aria-hidden="true" size={11} className="shrink-0" />
        <bdi dir="auto" className="min-w-0 truncate">{label}</bdi>
      </span>
    );
  }
  if (message.studioNodes?.length) {
    const label = `${t("studio.talk.chipAbout")} ${new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(message.studioNodes.map(({ name }) => name))}`;
    return (
      <span data-studio-note className="mt-1 flex min-w-0 items-start gap-1 text-[11px] text-ink-tertiary" title={label}>
        <Network aria-hidden="true" size={11} className="mt-0.5 shrink-0" />
        <bdi dir="auto" className="min-w-0 break-words">{label}</bdi>
      </span>
    );
  }
  if (message.via === "api") return <span data-via-bot-api className="mt-1 text-[11px] text-ink-tertiary" title={t("chat.viaBotApi")}>{t("chat.viaBotApi")}</span>;
  if (message.via !== "call") return null;
  return <span data-via-call className="mt-1 text-[11px] text-ink-tertiary" title={t("chat.viaCall")}>{t("chat.viaCall")}</span>;
}
