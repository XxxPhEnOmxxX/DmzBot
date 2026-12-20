import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStoreSelector } from "@/state/store-select";
import { desktopAppVersion } from "./app-links";
import { fetchBotComputers, type BotComputerRow } from "./bot-computers";
import { withBots } from "./device-bots";
import { buildDevices, type Device, type DeviceSources } from "./devices";
import { serverGrants } from "./use-permission";

/** How often the page reads its sources again while it is open and shown. */
export const DEVICES_POLL_MS = 5_000;

export interface DevicesView {
  devices: Device[];
  /** Everything has answered once (or failed): before that the map holds its space without a list. */
  loaded: boolean;
  /** Read every source again now, after an action or when an added device should be showing. */
  refresh: () => void;
}

/** Every device this place knows, read from the sources Settings already uses, again every few seconds while the page
 * is open and shown. `client`: this app drives another computer, which lists its own devices. */
export function useDevices({ client, name, kind }: { client: boolean; name: string; kind: DeviceSources["here"]["kind"] }): DevicesView {
  const vpsConfig = useStoreSelector((state) => state.config?.vps);
  const bots = useStoreSelector((state) => state.bots);
  const [botRows, setBotRows] = useState<BotComputerRow[] | null>(null);
  const [answered, setAnswered] = useState(false);
  const alive = useRef(true);

  const read = useCallback(async () => {
    if (client) { setAnswered(true); return; }
    const canSeeBotComputers = serverGrants("bots.trust");
    await Promise.allSettled([
      // Which computer each bot works on: `bots.trust`, read in the background so a sleeping Cloud stays asleep.
      canSeeBotComputers ? fetchBotComputers({ background: true })
        .then((body) => { if (alive.current) setBotRows(Array.isArray(body.rows) ? body.rows : null); }, () => { if (alive.current) setBotRows(null); }) : undefined,
    ]);
    if (alive.current) setAnswered(true);
  }, [client]);

  useEffect(() => {
    alive.current = true;
    void read();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void read(); }, DEVICES_POLL_MS);
    return () => { alive.current = false; window.clearInterval(timer); };
  }, [read]);

  const vps = useMemo(() => {
    const servers = vpsConfig?.servers ?? [];
    const alias = vpsConfig?.sshAlias?.trim();
    return [...(alias ? [{ alias }] : []), ...servers.map((server) => ({ alias: server.sshAlias, name: server.name }))];
  }, [vpsConfig]);

  const devices = useMemo(() => withBots(buildDevices({
    here: { name, kind, version: desktopAppVersion() },
    vps,
  }), botRows, kind, (botId) => bots.find((bot) => bot.id === botId)?.name ?? null), [name, kind, vps, botRows, bots]);

  return { devices, loaded: answered, refresh: () => void read() };
}
