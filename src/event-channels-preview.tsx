// Dev-only: the entry channels with made-up data at /event-channels-preview.html.
// ?open=<id> &skin=midnight|daylight &lang=pt-br &advanced=1 &state=failed|confirm|lacks|empty
import { useState } from "react";
import { createRoot } from "react-dom/client";

import type { ChannelView } from "../shared/event-channel-view";
import { ChannelPanel } from "./components/event-channels/ChannelPanel";
import { ChannelsSection } from "./components/event-channels/ChannelsSection";
import { TOOL_PAGE_TITLE, ToolPage, ToolPageHeader } from "./components/ToolPageShell";
import { loadLocale, t } from "./lib/i18n";
import { applySkinChoice, SKIN_IDS, type SkinId } from "./lib/skins";
import "./styles.css";

const params = new URLSearchParams(location.search), scenario = params.get("state"), now = Date.now(), HOUR = 3_600_000;
const base: ChannelView = {
  id: "on", name: "Pedidos", revision: 3, state: "on", pausedReason: null, wasOn: true, collecting: false, canChange: true, canRead: true, log: true,
  source: { mode: "webhook" }, slots: [{ slot: "main", bots: ["ana"] }], last: { at: now - 12 * 60_000, effect: "sent", why: null },
  day: { woke: 12, wouldWake: 0, ignored: 30, held: 3, heldWhy: "per-day" }, refused: { count: 4, lastAt: now - HOUR }, sample: null, missed: { subjects: 2, events: 5, since: now - 5 * HOUR }, requests: [],
};
const quiet = { refused: null, missed: null, last: null, day: { woke: 0, wouldWake: 0, ignored: 0, held: 0, heldWhy: null } } as const;
const channels: ChannelView[] = [
  base,
  { ...base, ...quiet, id: "watching", name: "Alertas do monitoramento", state: "watching", wasOn: false, slots: [{ slot: "north", bots: ["ana"] }, { slot: "south", unit: "t", name: "Suporte" }], last: { at: now - 3 * HOUR, effect: "would-wake", why: null } },
  { ...base, ...quiet, id: "collecting", name: "Formulários do site", state: "draft", wasOn: false, collecting: true, sample: { since: now - 2 * HOUR, events: 7 } },
  { ...base, ...quiet, id: "draft", name: "Contratos", state: "draft", wasOn: false, slots: [{ slot: "main" }] },
  { ...base, ...quiet, id: "unlogged", name: "Visitas", log: false, day: null },
  { ...base, ...quiet, id: "paused", name: "Entregas", state: "paused" },
  { ...base, ...quiet, id: "failing", name: "Estoque da matriz e das filiais, com reposição automática por fornecedor", state: "paused", pausedReason: "poll-failing", source: { mode: "poll", everyMinutes: 10, askedAt: now } },
  { ...base, ...quiet, id: "request", name: "Cobranças", requests: [{ id: "cr_1", at: now, bot: "ana", thread: "t" }] },
];
const confirm = { title: { key: "eventChannel.card.title.on", values: { name: "Alertas do monitoramento" } },
  says: [{ key: "eventChannel.card.address" }, { key: "eventChannel.card.wakes", values: { who: "Ana" } }, { key: "eventChannel.card.readersAll", values: { who: "Ana" } }, { key: "eventChannel.card.tells", values: { fields: "número, situação, cliente" } }, { key: "eventChannel.card.limits", values: { perMinute: 20, perDay: 500 } }],
  asks: [{ key: "eventChannel.card.case.connect" }, { key: "eventChannel.card.case.personal", values: { name: "cliente" } }] };
const lacks = [{ code: "slot-empty", slot: "main" }, { code: "need-missing", slot: "north", bot: "ana", need: "mcp:orders" }];
const field = (path: string, present: number, of: number, types = ["text"]) => ({ path, types, present, of });
const ignored = [
  { why: "other-type", type: "order.shipment.updated", hidden: false, since: now - 5 * HOUR, events: 50, fields: [field("order.id", 50, 50, ["number"]), field("order.status", 48, 50, ["text", "null"]), { ...field("sku", 90, 120), in: ["order.lines"] }], hiddenNames: 1, leftOut: 0 },
  { why: "other-type", type: null, hidden: true, since: now - 3 * HOUR, events: 4, fields: [field("id", 4, 4)], hiddenNames: 0, leftOut: 0 },
  { why: "unexpected", type: "order.updated", hidden: false, since: now - HOUR, events: 1, fields: [field("order.id", 1, 1)], hiddenNames: 0, leftOut: 0 },
];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("/api/event-channels/")) return url.includes("/api/") ? json({}) : realFetch(input, init);
  if (url.includes("/address") || url.includes("/secret")) return json({ url: "https://dmz.example/hooks/ch_exemplo", header: "x-secret", secret: "exemplo-de-segredo" });
  if (url.includes("/ignored")) return json({ groups: init?.method === "DELETE" || scenario === "empty" ? [] : ignored });
  if (url.includes("/trail")) return json({ lines: [{ id: 5, at: now - 9 * 60_000, effect: "held", why: "inside", count: 1, signal: "bot" }, { id: 4, at: now - 10 * 60_000, effect: "sent", why: null, count: 1, signal: "unanswered" }, { id: 3, at: now - 12 * 60_000, effect: "sent", why: null, count: 1 }, { id: 2, at: now - HOUR, effect: "ignored", why: "no-case", count: 3 }, { id: 1, at: now - 26 * HOUR, effect: "held", why: "per-day", count: 1 }], more: true });
  if (url.includes("/state") && scenario === "confirm") return json({ confirm }, 409);
  if (url.includes("/state") && scenario === "lacks") return json({ lacks }, 409);
  return json({});
};

function Preview() {
  const [open, setOpen] = useState(params.get("open")), channel = channels.find(({ id }) => id === open), botName = () => "Ana";
  return (
    <ToolPage>
      <ToolPageHeader backLabel={t("automations.back")} onBack={() => {}}><h1 className={TOOL_PAGE_TITLE}>{t("automations.title")}</h1></ToolPageHeader>
      <div className="relative flex min-h-0 flex-1">
        <div className="min-h-0 flex-1 overflow-y-auto"><div className="mx-auto w-full max-w-3xl p-4 sm:p-6">
          <ChannelsSection channels={channels} status={scenario === "failed" ? "failed" : "ready"} openId={open} botName={botName} onRetry={() => {}} onOpen={setOpen} onSwitch={({ id }) => setOpen(id)} />
        </div></div>
        {channel && <div className="absolute inset-y-0 end-0 z-30 flex shadow-2xl lg:static lg:shadow-none">
          <ChannelPanel key={channel.id} channel={channel} advanced={params.get("advanced") === "1"} mayExport botName={botName} onChanged={() => {}} onFlow={() => {}} onClose={() => setOpen(null)} onOpenRequest={() => {}} />
        </div>}
      </div>
    </ToolPage>
  );
}

const skin = params.get("skin") ?? "midnight";
applySkinChoice((SKIN_IDS as readonly string[]).includes(skin) ? skin as SkinId : "midnight");
await loadLocale(params.get("lang") ?? "en");
createRoot(document.getElementById("root")!).render(<div className="flex h-dvh bg-app text-ink"><Preview /></div>);
