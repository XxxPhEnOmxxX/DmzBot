// What a bot has connected, each with its switch, and what it is missing (2026-12-27-89). Turning one off holds at once,
// with an undo; turning one on, or saying yes to a request, is shown first. The card's two blocks share one of these.
import { createContext, useContext, useState, type ReactNode } from "react";
import type { BotConnection, BotConnectionRequest } from "../../../../shared/bot-connections";
import type { CapabilityId } from "../../../../shared/capabilities";
import { isConnectableSkill, isConnectionId } from "../../../../shared/connections";
import { nodeId } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { connectionWord } from "@/lib/studio/in-words";
import { readyBot } from "@/lib/ready-bots";
import { useBotConnections, type BotConnectionsRead } from "@/lib/studio/use-bot-connections";
import { api, ApiError } from "@/state/api";
import type { Bot } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { LoadFailed, Loading } from "../../LoadFailed";
import { Switch } from "../../SettingsPrimitives";
import { InlinePreview } from "../open/InlinePreview";
import { useStudioChanges } from "../use-studio-changes";
import { useCard } from "./card-hold";

interface Connections {
  answer: BotConnectionsRead;
  reload: () => void;
  changes: ReturnType<typeof useStudioChanges>;
  /** What became of a request that was said no to. */
  refused: string | null;
  refuse: (item: string) => void;
}
const Held = createContext<Connections | null>(null);
const useConnections = (): Connections => useContext(Held)!;

export function ConnectionsHolder({ bot, hold, children }: { bot: Bot; hold: () => () => void; children: ReactNode }) {
  const { who } = useCard();
  const stamp = JSON.stringify([bot.connections, bot.toolsOff, bot.toolsOn, bot.browser, bot.memoryEnabled, bot.capabilityProfile]);
  const { answer, reload } = useBotConnections(bot.id, who.edits || who.setsUp, stamp), changes = useStudioChanges({ hold });
  const [refused, setRefused] = useState<string | null>(null);
  const refuse = (item: string) => void api(`/api/bots/${encodeURIComponent(bot.id)}/connection-requests/${encodeURIComponent(item)}`, { method: "POST", body: JSON.stringify({ answer: "later" }) })
    .then(() => setRefused(t("studio.card.requests.refused")), (cause) => setRefused(cause instanceof ApiError ? cause.message : t("identity.error.unreachable"))).then(reload);
  return <Held.Provider value={{ answer, reload, changes, refused, refuse }}>{children}</Held.Provider>;
}

export const connectionName = ({ id, name }: Pick<BotConnection, "id" | "name">): string => isConnectionId(id) ? connectionWord(id) : name ?? t(`botAccess.capabilities.${id as CapabilityId}`);
const rowNode = (botId: string, item: string) => `${nodeId("bot", botId)}/${item}`;
const small = "ui-button ui-button-sm";

/** The yes under what asked for it, and why it could not be. */
function Asked({ at, title }: { at: string; title: string }) {
  const { changes } = useConnections(), { asking } = changes;
  if (asking?.node !== at) return null;
  return <InlinePreview title={title} applyLabel={t("studio.card.connections.connect")} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={changes.apply} onCancel={changes.cancel} />;
}

/** What was done, or why not, with the undo of what allows one. */
export function ConnectionNotice() {
  const { changes } = useConnections(), { notice } = changes;
  if (!notice) return null;
  return <p role={notice.failed ? "alert" : "status"} data-connection-notice className="flex flex-wrap items-center gap-2 border-t border-hairline px-3 py-2 text-[12px] leading-4 text-ink-secondary">
    <span className="min-w-0 flex-1">{notice.text}</span>
    {notice.change !== undefined && <button type="button" className={small} aria-disabled={notice.sending || undefined} onClick={changes.undo}>{t("common.undo")}</button>}
  </p>;
}

/** The rows of what it has; `connected` leaves out what it has not (the map's node). */
export function ConnectionRows({ connected = false }: { connected?: boolean }) {
  const { bot, save, saving } = useCard(), { answer, reload, changes } = useConnections();
  const busy = useStoreSelector((state) => Boolean(state.bots.find((one) => one.id === bot.id)?.busy));
  if (answer === "failed") return <LoadFailed text={t("studio.card.connections.failed")} onRetry={reload} className="px-3 py-2" />;
  if (!answer) return <Loading className="px-3 py-2" />;
  const rows = connected ? answer.items.filter(({ on }) => on) : answer.items;
  const flip = (row: BotConnection) => {
    const at = rowNode(bot.id, row.id), name = connectionName(row);
    if (row.id === "memory") return void save({ memoryEnabled: !row.on }, { at: "capabilities", said: t("common.saved"), absent: { memoryEnabled: true } });
    if (row.on) changes.change({ op: "disconnect_bot", bot: bot.id, items: [row.id] }, { node: at, text: t("studio.card.connections.disconnected", { name }) });
    else changes.change({ op: "connect_bot", bot: bot.id, items: [row.id], opens: true }, { node: at, text: "" });
  };
  const list = <ul data-connection-rows>
    {rows.map((row) => {
      const name = connectionName(row), at = rowNode(bot.id, row.id);
      return <li key={row.id} data-connection={row.id} className="px-3 py-1.5">
        <div className="flex min-h-8 items-center gap-3">
          <div className="min-w-0 flex-1">
            <span className="block text-[13px] leading-[18px]">{name}</span>
            <span className="block text-[12px] leading-4 text-ink-secondary">{t(`studio.card.connections.origin.${row.origin}`)}</span>
            {isConnectableSkill(row.id) && <span className="block text-[12px] leading-4 text-ink-secondary">{t("studio.card.connections.ownerReopens")}</span>}
          </div>
          {row.can ? <Switch compact checked={row.on} aria-label={name} aria-disabled={saving("capabilities") || undefined} className="touch:before:absolute touch:before:-inset-3" onClick={() => flip(row)} />
            : <span className="shrink-0 text-[12px] leading-4 text-ink-secondary">{t(row.on ? "botPanel.on" : "botPanel.off")}</span>}
        </div>
        <Asked at={at} title={t("studio.card.connections.ask", { name, bot: bot.name })} />
      </li>;
    })}
    {busy && <li className="px-3 py-1 text-[12px] leading-4 text-ink-secondary">{t("botAccess.nextTurn")}</li>}
  </ul>;
  // The row a link to the connections lands on; the map's node, which shows only what is connected, has none.
  return connected ? list : <div data-card-row="connections">{list}</div>;
}

/** Whether there is a request to show, for the block that holds them to be drawn. */
export function useHasRequests(): boolean {
  const { answer, refused } = useConnections();
  return refused !== null || (answer !== null && answer !== "failed" && (answer.requests === null || answer.requests.length > 0));
}

export function ConnectionRequestRows() {
  const { bot } = useCard(), { answer, changes, refused, refuse } = useConnections();
  const requests = answer && answer !== "failed" ? answer.requests : [];
  const connect = (request: BotConnectionRequest) => {
    const [family, ...rest] = request.item.split(":"), at = rest.length ? rowNode(bot.id, `request/${request.item}`) : rowNode(bot.id, request.item);
    if (rest.length) changes.change({ op: "release_resource", family: family as "mcp" | "app", name: rest.join(":"), node: nodeId("bot", bot.id) }, { node: at, text: "" });
    else changes.change({ op: "connect_bot", bot: bot.id, items: [request.item], ...(request.opens && { opens: true as const }) }, { node: at, text: "" });
  };
  return <div data-connection-requests>
    {refused && <p role="status" className="px-3 py-1.5 text-[12px] leading-4 text-ink-secondary">{refused}</p>}
    {requests === null && <p role="alert" className="px-3 py-1.5 text-[12px] leading-4 text-danger">{t("studio.card.requests.unreadable")}</p>}
    <ul className="divide-y divide-hairline">
      {requests?.map((request) => ({ ...request, name: isConnectionId(request.item) ? connectionWord(request.item) : request.name })).map((request) => <li key={request.item} data-connection-request={request.item} className="px-3 py-2 text-[13px] leading-[18px]">
        <span className="block font-medium">{request.name}</span>
        <span className="block text-ink-secondary">{why(request, bot.name)}</span>
        {request.may ? <div className="mt-1.5 flex gap-2">
          <button type="button" className={`${small} ui-button-primary`} aria-label={t("studio.card.requests.connectNamed", { name: request.name })} onClick={() => connect(request)}>{t("studio.card.connections.connect")}</button>
          <button type="button" className={small} aria-label={t("studio.card.requests.refuseNamed", { name: request.name })} onClick={() => refuse(request.item)}>{t("studio.card.requests.refuse")}</button>
        </div> : <span className="block text-ink-secondary">{t(`studio.card.requests.who.${request.who ?? "manages"}`)}</span>}
        {request.item.includes(":") && <Asked at={rowNode(bot.id, `request/${request.item}`)} title={t("studio.card.connections.ask", { name: request.name, bot: bot.name })} />}
      </li>)}
    </ul>
  </div>;
}

function why({ forgotten, reason, origin, model }: BotConnectionRequest, bot: string): string {
  if (forgotten) return t("studio.card.requests.forgotten");
  if (reason) return t("studio.card.requests.wrote", { bot, reason });
  if (origin === "backup") return t("studio.card.requests.backup");
  if (origin === "package") return t("studio.card.requests.package");
  return t("studio.card.requests.model", { model: model === "new" || !model ? t("sidebar.newBot") : readyBot(model)?.name ?? model });
}
