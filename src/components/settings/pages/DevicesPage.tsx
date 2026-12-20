import { OfficeNetworkSection } from "../../devices/OfficeNetworkSection";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Laptop } from "lucide-react";
import { deviceGroup, groupByKind, type Device, type DeviceAction, type DeviceGroup } from "@/lib/devices";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { useDevices } from "@/lib/use-devices";
import { api } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import { Segmented } from "../../bot-panel/rows";
import { withinPage } from "../../devices/page-input";
import { DevicesAttention, DevicesNotice, GroupSection, HereSection, type Opened } from "../../devices/DeviceRows";
import { DeviceMap, deviceMapShown } from "../../devices/DeviceMap";
import { needsFirst, needsPerson } from "../../devices/device-parts";
import { sshAliasOfAnchor } from "../../devices/device-words";
import { SettingsMark } from "../../SettingsPrimitives";
import { PlaceBadge } from "../SettingsNav";
import { devicesPlaceKey, setDevicesSignal } from "../devices-signal";
import { useSettingsShell } from "../settings-shell";

type DevicesView = "list" | "map";

export function DevicesPage() {
  const { ctx, place, go, anchor } = useSettingsShell();
  const config = useStoreSelector((state) => state.config);
  // A server in server mode has no lent computers or Cloud phones: the page offers none and asks none of them.
  const server = ctx.identity === true;
  const { devices, loaded, refresh } = useDevices({ here: false, client: ctx.client, name: place.name, kind: place.kind,
    serverSessions: server ? ctx.can("server.manage") : undefined });
  const [view, setView] = useState<DevicesView>(() => (anchor === "map" ? "map" : "list"));
  const [open, setOpen] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; group: DeviceGroup | null } | null>(null);

  const focusNode = (id: string) => window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-device-node="${CSS.escape(id)}"]`)?.focus());

  // Keep the view synchronized with Settings search anchors and deep links.
  const lastAnchor = useRef(anchor);
  useLayoutEffect(() => {
    if (lastAnchor.current === anchor) return;
    lastAnchor.current = anchor;
    if (!anchor) return;
    if (anchor === "map") setView("map");
    else if (anchor === "phones" || anchor === "office-network" || sshAliasOfAnchor(anchor)) setView("list");
  }, [anchor]);

  const openRow = (id: string) => {
    setNotice(null);
    setView("list");
    setOpen(id);
    window.requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-device-row="${CSS.escape(id)}"]`);
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      row?.scrollIntoView?.({ block: "start", behavior: still ? "auto" : "smooth" });
      row?.querySelector<HTMLElement>("[data-device-node]")?.focus({ preventScroll: true });
    });
  };
  const openedFor = useRef<string | null>(null);
  const openRowNow = useRef(openRow);
  openRowNow.current = openRow;
  useEffect(() => {
    const alias = sshAliasOfAnchor(anchor);
    if (!alias) { openedFor.current = null; return; }
    if (openedFor.current === anchor) return;
    const found = devices.find((device) => device.sources.some((source) => source.type === "vps" && source.id === alias));
    if (!found) return;
    openedFor.current = anchor;
    openRowNow.current(found.id);
  }, [anchor, devices]);

  const groups = groupByKind(devices, { all: true }).map((entry) => ({ ...entry, devices: needsFirst(entry.devices) }));
  const needing = groups.flatMap((entry) => entry.devices.filter(needsPerson));
  const signalPlace = devicesPlaceKey(place);
  const needsYou = needing.length > 0;
  const phoneConnected = devices.some((device) => device.kind === "phone" && device.status === "online");
  useEffect(() => { if (loaded) setDevicesSignal({ place: signalPlace, needsYou, phoneConnected }); }, [loaded, signalPlace, needsYou, phoneConnected]);

  const act = async (device: Device, action: DeviceAction) => {
    setFailure(null);
    try {
      switch (action.type) {
        case "copy-address": await copyText(action.address); return;
        case "copy-update": setOpen(device.id); return;
        case "manage": go(action.page, action.anchor); return;
        case "remove": {
          if (action.source.type === "session") await api(`/api/auth/sessions/${encodeURIComponent(action.source.id)}`, { method: "DELETE" });
          if (open === device.id) setOpen(null);
          setNotice({ text: t("devicesPage.removed", { name: device.name }), group: deviceGroup(device) });
          break;
        }
      }
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
    refresh();
  };

  const close = () => {
    const id = open;
    setOpen(null);
    if (id) focusNode(id === "here" ? "here" : id);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !withinPage(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  const opened: Opened = {
    id: open,
    toggle: (id) => { setNotice(null); setOpen((now) => (now === id ? null : id)); },
    close,
    onRemoved: (text, device) => { setOpen(null); setNotice(text ? { text, group: deviceGroup(device) } : null); refresh(); },
  };

  const here = devices.find((device) => device.here)!;
  const mark: ReactNode = place.kind === "computer" ? <SettingsMark><Laptop /></SettingsMark> : <PlaceBadge place={place} size={28} />;
  const now = Date.now();
  const onAction = (device: Device, action: DeviceAction) => void act(device, action);
  const noticeLine = notice && <DevicesNotice text={notice.text} onDismiss={() => setNotice(null)} />;
  const mapShown = deviceMapShown();
  const showMap = mapShown && view === "map";

  return <>
    {failure && <p role="alert" className="px-4 text-[13px] leading-[18px] text-danger">{failure}</p>}
    {notice && !notice.group && noticeLine}

    {mapShown && (
      <div data-devices-toolbar="" className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span />
        <div className="w-fit min-w-[128px]">
          <Segmented<DevicesView>
            label={t("devicesPage.view.label")}
            attr="data-devices-view"
            value={view}
            onChange={setView}
            options={[
              { value: "list", label: t("devicesPage.view.list") },
              { value: "map", label: t("devicesPage.view.map") },
            ]}
          />
        </div>
      </div>
    )}

    <DevicesAttention needing={needing} now={now} onOpen={openRow} />

    {showMap ? (
      <DeviceMap devices={devices} mark={mark} loaded={loaded} onOpen={openRow} now={now} />
    ) : (
      <>
        <HereSection device={here} mark={mark} opened={opened} onAction={onAction} now={now} titled />
        {groups.filter((entry) => !server || entry.devices.length > 0 || notice?.group === entry.group).map((entry) => (
          <GroupSection key={entry.group} group={entry.group} devices={entry.devices} opened={opened} onAction={onAction} now={now}
            block={entry.group === "phones" ? "phones" : undefined} notice={notice?.group === entry.group ? noticeLine : undefined} />
        ))}
        <OfficeNetworkSection team={Boolean(config?.team)} />
      </>
    )}
  </>;
}
