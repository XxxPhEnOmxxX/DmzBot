import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import { desktopAppVersion } from "./app-links";
import { fetchBotComputers, type BotComputerRow } from "./bot-computers";
import { withBots } from "./device-bots";
import { buildDevices, type Device, type DeviceSources, type SignedInDevice } from "./devices";
import { isOwnerOrAdmin } from "./session";
import { readSharedSessionState } from "./shared-session";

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
 * is open and shown. `client`: this app drives another computer, which lists its own devices. `serverSessions` is set on
 * a server in server mode: whether this person may read its signed-in devices. */
export function useDevices({ client, name, kind, serverSessions }: { client: boolean; name: string; kind: DeviceSources["here"]["kind"]; serverSessions?: boolean }): DevicesView {
  const vpsConfig = useStoreSelector((state) => state.config?.vps);
  const bots = useStoreSelector((state) => state.bots);
  const [sessions, setSessions] = useState<DeviceSources["sessions"]>(null);
  const [botRows, setBotRows] = useState<BotComputerRow[] | null>(null);
  const [answered, setAnswered] = useState(false);
  const alive = useRef(true);

  const read = useCallback(async () => {
    if (client) { setAnswered(true); return; }
    const session = await readSharedSessionState().catch(() => null);
    const admin = isOwnerOrAdmin(session);
    await Promise.allSettled([
      // Signed-in devices are an admin route: anyone else is never asked for them (a refusal every few seconds).
      (serverSessions ?? admin) ? api<{ sessions?: SignedInDevice[]; current?: string | null }>("/api/auth/sessions", { background: true })
        .then((body) => { if (alive.current) setSessions({ sessions: Array.isArray(body.sessions) ? body.sessions : [], current: typeof body.current === "string" ? body.current : null }); }) : undefined,
      // Which computer each bot works on: an admin route too, read in the background so a sleeping Cloud stays asleep.
      admin ? fetchBotComputers({ background: true })
        .then((body) => { if (alive.current) setBotRows(Array.isArray(body.rows) ? body.rows : null); }, () => { if (alive.current) setBotRows(null); }) : undefined,
    ]);
    if (alive.current) setAnswered(true);
  }, [client, serverSessions]);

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
    sessions, vps,
  }), botRows, kind, (botId) => bots.find((bot) => bot.id === botId)?.name ?? null), [name, kind, sessions, vps, botRows, bots]);

  return { devices, loaded: answered, refresh: () => void read() };
}
