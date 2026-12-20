import type { ReactNode } from "react";
import { BotAvatar } from "@/components/Avatar";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { lastSeen } from "@/lib/pairing-time";
import type { Device, DeviceAction } from "@/lib/devices";
import { vpsServerId } from "../../../shared/bot-computers";
import { VpsServerEditor } from "../keys/VpsServerEditor";
import { updateCommand } from "@/lib/update-command";
import { needOf, useBotsOn } from "./device-parts";
import { CommandRow } from "./CommandRow";
import { kindLabel, routeList } from "./device-words";

export function actionLabel(action: DeviceAction): string {
  switch (action.type) {
    case "switch": return t("devicesPage.action.goToBots");
    case "retry": return t("devicesPage.action.tryAgain");
    case "copy-address": return t("servers.copyAddress");
    case "copy-update": return t("devicesPage.action.howToUpdate");
    case "manage": return t("devicesPage.action.manage");
    case "turn-on-way": return t("devicesPage.action.turnOnWay");
    case "reconnect": return t("serverSetup.reconnect");
    case "uninstall": return t("serverSetup.uninstall");
  }
}

/** A server bots reach over SSH: the id its editor takes. */
export const vpsOf = (device: Device): string | null => {
  const source = device.sources.find((one) => one.type === "vps");
  return source ? vpsServerId(source.id) : null;
};

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 @min-[440px]/rows:flex-row @min-[440px]/rows:items-baseline @min-[440px]/rows:gap-3">
      <dt className="shrink-0 text-[12px] leading-4 text-ink-tertiary @min-[440px]/rows:w-24">{label}</dt>
      <dd className="min-w-0 break-words text-[13px] leading-[18px] text-ink-secondary">{children}</dd>
    </div>
  );
}

export function ActionButton({ device, action, onAction, main = false }: { device: Device; action: DeviceAction; onAction: (device: Device, action: DeviceAction) => void; main?: boolean }) {
  return (
    <button type="button" data-device-action={action.type} onClick={() => onAction(device, action)}
      aria-label={`${actionLabel(action)}: ${device.name}`}
      className={main ? "ui-button ui-button-primary shrink-0" : "ui-button shrink-0"}>{actionLabel(action)}</button>
  );
}

/** The ways it reaches this place. */
function ConnectedBy({ device }: { device: Device }) {
  return (
    <Detail label={t("devicesPage.detail.connectedBy")}>
      {device.routes.length > 0 && <span className="block">{routeList(device.routes)}</span>}
    </Detail>
  );
}
/** What it needs first, then the other actions. */
function orderActions(device: Device): DeviceAction[] {
  const need = needOf(device);
  return [...(need ? [need] : []), ...device.actions.filter((action) => action !== need)];
}

/** The bots that work on it by face and name; with none, what bots can do with it. */
function BotsDetail({ device }: { device: Device }) {
  const bots = useBotsOn(device);
  if (bots.length) {
    return <ul data-device-bot-names="" className="flex flex-wrap gap-x-3 gap-y-1">
      {bots.map((bot) => <li key={bot.id} className="flex min-w-0 items-baseline gap-1.5 text-ink"><span className="self-center"><BotAvatar bot={bot} size={16} /></span><span className="break-words">{bot.name}</span></li>)}
    </ul>;
  }
  return <>{device.canRunBots ? t("devicesPage.detail.runsOwnBots") : device.canHostComputer ? t("devicesPage.detail.botsWorkOnIt") : t("devicesPage.detail.usesBots")}</>;
}

/**
 * A device's details, open under its row: what it is, how it connects and which bots work on it; the update command when
 * it needs one; the lend switch or a server's own editor; then its other actions. Pair again opens its form right here.
 */
export function DeviceDetails({ device, onAction, onRemoved, now }: {
  device: Device; onAction: (device: Device, action: DeviceAction) => void; onRemoved: (notice: string | null) => void; now: number;
}) {
  const need = needOf(device);
  const update = device.actions.find((action) => action.type === "copy-update");
  const actions = orderActions(device).filter((action) => action.type !== "copy-update");
  const vps = vpsOf(device);
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col gap-2">
        <Detail label={t("devicesPage.detail.type")}>{vps ? t("keys.vps.ownServer") : kindLabel(device.kind)}</Detail>
        {!device.here && device.routes.length > 0 && <ConnectedBy device={device} />}
        {device.address && <Detail label={t("devicesPage.detail.address")}><span className="select-text break-all font-mono text-[12px]">{device.address}</span></Detail>}
        {device.version && <Detail label={t("devicesPage.detail.version")}>{device.version}</Detail>}
        {device.lastSeen && device.status !== "online" && <Detail label={t("devicesPage.detail.lastSeen")}>{lastSeen(device.lastSeen, now)}</Detail>}
        <Detail label={t("devicesPage.detail.bots")}><BotsDetail device={device} /></Detail>
      </dl>
      {device.note === "unreachable" && <p data-device-unreachable="" className="text-[13px] leading-[18px] text-ink-secondary">{t("devicesPage.detail.unreachableLine", { name: device.name })}</p>}
      {update?.type === "copy-update" && (() => {
        const command = updateCommand(update.install);
        return (
          <div data-device-update="" className="flex flex-col gap-1.5">
            <p className="text-[13px] leading-[18px] text-ink">{command ? t("devicesPage.update.runPlain", { name: device.name, app: productName() }) : t("servers.behind.fromSource")}</p>
            {command && <CommandRow label="" command={command} />}
          </div>
        );
      })()}
      {device.usesThisComputer && <p className="text-[13px] leading-[18px] text-ink-secondary">{t("servers.share.on", { name: device.name })}</p>}
      {vps && <div data-device-ssh-editor=""><VpsServerEditor serverId={vps} onRemoved={onRemoved} /></div>}
      {actions.length > 0 && <div data-device-actions="" className="flex flex-wrap items-center gap-2">
          {actions.map((action) => <ActionButton key={action.type} device={device} action={action} main={action === need} onAction={onAction} />)}
        </div>}
    </div>
  );
}
