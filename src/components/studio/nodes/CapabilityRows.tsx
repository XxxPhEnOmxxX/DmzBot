// The capabilities of a bot in its Tools node (2026-12-27-89): the minimum, and what is connected, each with the switch
// that disconnects it. Turning one on again is done in the bot's card, where what it gives is shown first.
import type { StudioView } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { Switch } from "../../SettingsPrimitives";
import { itemLabel } from "../item-label";
import { useStudioChanges } from "../use-studio-changes";

const MINIMUM = ["memory", "conversations", "cards"] as const;

export function CapabilityRows({ bot, node, view, hold }: { /** The id of the bot, and of its node. */ bot: string; node: string; view: StudioView; hold: () => () => void }) {
  const { notice, change, undo } = useStudioChanges({ hold });
  const memoryOn = useStoreSelector((state) => state.bots.find((one) => one.id === bot)?.memoryEnabled !== false);
  const connected = view.items.filter((item) => item.holder === node && item.family === "capability");
  const row = (id: string, name: string, origin: "minimum" | "own", on: boolean, can: boolean) => {
    return <li key={id} data-capability={id} className="flex min-h-12 items-center gap-3 px-3 py-1.5">
      <div className="min-w-0 flex-1">
        <span className="block text-[13px] leading-[18px]">{name}</span>
        <span className="block text-[12px] leading-4 text-ink-secondary">{t(`studio.card.connections.origin.${origin}`)}</span>
      </div>
      {can ? <Switch compact checked={on} aria-label={name} className="touch:before:absolute touch:before:-inset-3" onClick={() => change({ op: "disconnect_bot", bot, items: [id] }, { node: `${node}/${id}`, text: t("studio.card.connections.disconnected", { name }) })} />
        : <span className="shrink-0 text-[12px] leading-4 text-ink-secondary">{t(on ? "botPanel.on" : "botPanel.off")}</span>}
    </li>;
  };
  return <>
    {notice && <p role={notice.failed ? "alert" : "status"} className="flex items-center gap-2 border-b border-hairline px-3 py-2 text-[12px] leading-4 text-ink-secondary">
      <span className="min-w-0 flex-1">{notice.text}</span>
      {notice.change !== undefined && <button type="button" className="ui-button ui-button-sm" onClick={undo}>{t("common.undo")}</button>}
    </p>}
    <ul className="divide-y divide-hairline border-b border-hairline">
      {MINIMUM.map((id) => row(id, itemLabel(id), "minimum", id !== "memory" || memoryOn, false))}
      {/* The name arrives in the reader's words (in-words.ts); the id of the connection ends the item's. */}
      {connected.map((item) => row(item.id.slice(item.id.lastIndexOf("/") + 1), item.name, "own", item.state !== "off", item.state !== "off" && item.can.some((one) => one.op === "disconnect_bot" && one.allowed)))}
    </ul>
  </>;
}
