import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { webhookCalls } from "@/lib/automations";
import { t } from "@/lib/i18n";
import { whenLabel } from "@/lib/schedule-label";
import { useServerGrants } from "@/lib/use-permission";
import type { WebhookTrigger } from "@/lib/webhooks";
import { api } from "@/state/api";
import { useReloadWebhooks } from "@/state/reload-routines";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { BotApiCard, callsLine, type BotApiView } from "../../bot-settings/BotApiCard";
import { LoadFailed } from "../../LoadFailed";
import { Switch } from "../../SettingsPrimitives";
import { NodeModal } from "../open/NodeModal";
import { ReadingCard } from "../open/ReadingCard";
import { CardBlock, CardRow } from "./CardRow";
import { useCard } from "./card-hold";

/** The ways into the bot from outside. */
export function OutsideBlock() {
  const { bot } = useCard(), { webhooks, failed } = useStoreSelector((state) => ({ webhooks: state.webhooks, failed: state.webhooksLoadState === "error" }), sameFields), reload = useReloadWebhooks();
  const { who } = useCard(), own = webhooks.filter(({ botId }) => botId === bot.id);
  return <CardBlock id="outside" title={t("studio.card.outside")} rows={[
    <BotApiRow key="bot-api" />,
    // A webhook is made with the automations: with none here there is nothing to say.
    own.length > 0 ? <WebhooksRow key="webhooks" webhooks={own} /> : who.edits && failed && <CardRow key="webhooks" id="webhooks" label={t("botAccess.webhooks.title")}><LoadFailed onRetry={reload} className="mt-1" /></CardRow>,
  ]} />;
}

function BotApiRow() {
  const { bot, who } = useCard(), opens = useServerGrants("webhooks.create"), starter = useStoreSelector((state) => state.config?.cloudStarter === true);
  const [view, setView] = useState<BotApiView | "failed" | null>(null), [open, setOpen] = useState(false), title = t("botApi.title");
  useEffect(() => {
    if (open || starter) return;
    let current = true;
    void api<BotApiView>(`/api/bots/${encodeURIComponent(bot.id)}/bot-api`).catch(() => "failed" as const).then((found) => { if (current) setView(found); });
    return () => { current = false; };
  }, [bot.id, open, starter]);
  if (starter) return <CardRow id="bot-api" label={title} value={t("botApi.starter")} />;
  if (view === null || view === "failed") return <CardRow id="bot-api" label={title} value={t(view ? "common.loadFailed" : "common.loading")} />;
  const changes = who.edits && opens && view.canManage;
  return <>
    <CardRow id="bot-api" label={title} onEdit={changes ? () => setOpen(true) : undefined} mark={view.paused ? t("botApi.paused") : view.enabled && view.canTakeCalls === false ? t("botApi.cantTake") : undefined}
      value={view.enabled ? [t("botPanel.on"), ...(changes ? [callsLine(view)] : [])].join(" · ") : t("botPanel.off")} />
    {/* The key lives in what the window holds, and goes with it. */}
    {open && <NodeModal onClose={() => setOpen(false)} steps={[{ title, body: <BotApiCard bot={bot} titled={false} className="rounded-none bg-transparent p-0" /> }]} />}
  </>;
}

type Turned = Partial<Pick<WebhookTrigger, "enabled" | "verificationPending">>;

function WebhooksRow({ webhooks }: { webhooks: readonly WebhookTrigger[] }) {
  const { who, write, saving, below } = useCard(), changes = useServerGrants("webhooks.create") && who.edits, dispatch = useStoreDispatch();
  const attempts = useStoreSelector((state) => state.webhookAttempts), [reading, setReading] = useState<string | null>(null), read = webhooks.find(({ id }) => id === reading);
  const turn = (webhook: WebhookTrigger) => {
    // One still being tried out starts for real when it is turned on or off by hand.
    const of = (from: Turned): Turned => ({ enabled: from.enabled, ...(webhook.verificationPending && { verificationPending: from.verificationPending ?? false }) });
    void write<Turned>({
      field: `webhook:${webhook.id}`, to: of({ enabled: !webhook.enabled }),
      read: async () => {
        const kept = (await api<{ webhooks: WebhookTrigger[] }>("/api/webhooks")).webhooks.find(({ id }) => id === webhook.id);
        if (!kept) throw new Error(t("studio.card.webhook.gone"));
        return of(kept);
      },
      write: async (to) => {
        const { webhook: kept } = await api<{ webhook: WebhookTrigger }>(`/api/webhooks/${encodeURIComponent(webhook.id)}`, { method: "PATCH", body: JSON.stringify(to) });
        dispatch({ type: "webhookPatched", webhook: kept });
        return of(kept);
      },
    }, { at: `webhook:${webhook.id}`, said: t("common.saved") });
  };
  return <CardRow id="webhooks" label={t("botAccess.webhooks.title")}>
    <ul className="mt-0.5">
      {webhooks.map((webhook) => {
        const { id, name, enabled, deliveryCount, contentHidden } = webhook, deliveries = t("studio.card.webhook.deliveries", { name });
        return <li key={id} className="py-1">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div title={name} className="truncate text-[13px] leading-[18px]"><bdi>{name}</bdi></div>
              <div className="text-[12px] leading-4 text-ink-secondary">{[t(enabled ? "botAccess.webhooks.active" : "botAccess.webhooks.paused"), t("botAccess.webhooks.deliveries", { count: deliveryCount })].join(" · ")}</div>
            </div>
            {/* What came in is told only to who wrote it. */}
            {!contentHidden && <button type="button" data-card-read onClick={() => setReading(id)} aria-label={deliveries} title={deliveries} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><ChevronRight size={14} aria-hidden className="rtl:-scale-x-100" /></button>}
            {changes && <Switch checked={enabled} aria-label={name} aria-disabled={saving(`webhook:${id}`) || undefined} onClick={() => turn(webhook)} />}
          </div>
          {below(`webhook:${id}`)}
        </li>;
      })}
    </ul>
    {read && !read.contentHidden && <ReadingCard title={read.name} note={t("automations.calls.title")} onClose={() => setReading(null)}><Calls calls={webhookCalls(read.id, attempts)} /></ReadingCard>}
  </CardRow>;
}

function Calls({ calls }: { calls: ReturnType<typeof webhookCalls> }) {
  if (!calls.length) return <p className="text-ink-secondary">{t("automations.calls.none")}</p>;
  return <ul className="space-y-3">
    {calls.map(({ id, at, ok, reason, preview }) => <li key={id}>
      <div className="flex justify-between gap-3"><span className={ok ? undefined : "text-warning"}>{reason}</span><span className="shrink-0 text-[12px] text-ink-secondary">{whenLabel(at)}</span></div>
      {preview && <pre dir="auto" className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-inset px-2.5 py-2 font-mono text-[12px] leading-4">{preview}</pre>}
    </li>)}
  </ul>;
}
