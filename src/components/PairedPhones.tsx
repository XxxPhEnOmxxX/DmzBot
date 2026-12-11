import { t } from "@/lib/i18n";
import type { PhoneDevice, PhoneSetupController } from "./PhoneSetupFlow";
import { Switch } from "./SettingsPrimitives";
import { relative } from "./PhoneDevicesSection";

const ROUTE_LABEL = { wifi: "remote.devices.route.wifi", tailscale: "remote.devices.route.tailscale" } as const;

/** Connected first, then the most recently seen. */
export function sortPhones(devices: PhoneDevice[], connected: ReadonlySet<string>): PhoneDevice[] {
  return [...devices].sort((a, b) => Number(connected.has(b.id)) - Number(connected.has(a.id)) || b.lastSeenAt - a.lastSeenAt);
}

/** One line under the name: the live route, or when it was last seen. An old app connected over plain HTTP says so. */
export function phoneSubtitle(device: PhoneDevice, connected: boolean, e2eEnabled: boolean): string {
  const parts: string[] = [];
  if (device.route) parts.push(t("remote.devices.connected", { route: t(ROUTE_LABEL[device.route]) }));
  else if (connected) parts.push(e2eEnabled && !device.e2eAt ? t("remote.devices.connectedLegacy") : t("remote.devices.connectedNow"));
  else parts.push(t("remote.devices.lastSeen", { when: relative(device.lastSeenAt) }));
  return parts.join(" · ");
}

/** A paired phone's own controls, in its details: cloud desktops and the browser. */
export function PhoneControls({ device, c, onChanged }: { device: PhoneDevice; c: PhoneSetupController; onChanged?: () => void }) {
  const act = (ask: Parameters<PhoneSetupController["act"]>[0]) => void c.act(ask).then(() => onChanged?.());
  return (
    <div data-phone-controls={device.id} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[14px] leading-5 text-ink">{t("remote.devices.desktopsTitle")}</div>
          <div className="mt-0.5 text-[13px] leading-[18px] text-ink-secondary">{t("remote.devices.desktopsLine")}</div>
        </div>
        <Switch
          checked={device.cloudDesktopAccess}
          aria-label={t("remote.devices.desktopsAria", { name: device.name })}
          disabled={c.busy}
          data-phone-cloud-desktop=""
          onClick={() => act((companion) => companion.cloudDesktop(device.id, !device.cloudDesktopAccess))}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[14px] leading-5 text-ink">{t("remote.devices.browserTitle")}</div>
          <div className="mt-0.5 text-[13px] leading-[18px] text-ink-secondary">{t("remote.devices.browserLine")}</div>
        </div>
        <Switch
          checked={device.browserControlAccess === true}
          aria-label={t("remote.devices.browserUseAria", { name: device.name })}
          disabled={c.busy}
          data-phone-browser=""
          onClick={() => act((companion) => companion.browserControl(device.id, !device.browserControlAccess))}
        />
      </div>
    </div>
  );
}
