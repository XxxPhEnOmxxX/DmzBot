// Dev-only gallery of Settings → Devices, served at /devices-preview.html; not in the packaged app. It mounts the real
// Settings window and answers every /api request itself, so nothing reaches a server.
// ?place=server|cloud&devices=full|none|one|ten&bots=full|none|unknown|forbidden&select=<device id>
//  &skin=midnight|daylight&advanced=1&page=<Settings page id>&long=1 (long names)
//  &vps=default (a default SSH server too; page=ai&advanced=1 shows the Self-hosted VPS panel under AI's computers)
//  &map=0|1 (the picture above the list off or on, whatever SHOW_DEVICE_MAP says)
//  &team=1 (a Team Cloud's admin: the Office network section) &office=add|install (its Add form; a connector's set-up steps)
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SettingsModal } from "@/components/SettingsModal";
import { overrideDeviceMap } from "@/components/devices/DeviceMap";
import { loadLocale } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { applySkinChoice, SKIN_IDS, type SkinId } from "@/lib/skins";
import { initialState, StoreContext } from "@/state/store";
import "./styles.css";

const params = new URLSearchParams(location.search);
const place = params.get("place") === "cloud" ? "cloud" : "server";
const shown = params.get("devices") ?? "full";
const full = shown === "full" || shown === "ten";
const ten = shown === "ten";
const skin = params.get("skin") ?? "midnight";
const long = params.get("long") === "1";
applySkinChoice(SKIN_IDS.includes(skin as SkinId) ? (skin as SkinId) : "midnight");
setAdvancedMode(params.get("advanced") === "1");
overrideDeviceMap(params.get("map") === "0" ? false : params.get("map") === "1" ? true : null);
await loadLocale(params.get("lang") ?? "en");

const now = Date.now();
const MIN = 60_000;
const sessions: Array<Record<string, unknown>> = shown === "one" ? [
  { id: "s-mini", label: "Studio Mac mini", scopes: ["admin", "client"], createdAt: now - 9e8, lastSeenAt: now - 2 * MIN, expiresAt: now + 9e8 },
] : full ? [
  { id: "s-mini", label: "Studio Mac mini", scopes: ["admin", "client"], createdAt: now - 9e8, lastSeenAt: now - 2 * MIN, expiresAt: now + 9e8, audience: "own", pairedAgainAt: now - 2 * MIN },
  { id: "s-air", label: long ? "Ada’s MacBook Air in the kitchen next to the family tablet stand" : "Ada’s MacBook Air", scopes: ["admin", "client"], createdAt: now - 9e8, lastSeenAt: now - 3 * 60 * MIN, expiresAt: now + 9e8 },
  { id: "s-chrome", label: "Chrome on Windows", scopes: ["client"], createdAt: now - 9e8, lastSeenAt: now - 26 * 60 * MIN, expiresAt: now + 9e8, audience: "guest", reach: "lan" },
  ...(place === "cloud" ? [{ id: "s-phone", label: "Safari on iPhone", scopes: ["admin", "client"], createdAt: now - 9e8, lastSeenAt: now - MIN, expiresAt: now + 9e8 }] : []),
] : [];
const BOTS = [
  { id: "b1", name: "Scout", color: "green" }, { id: "b2", name: "Writer", color: "purple" }, { id: "b3", name: "Builder", color: "orange" },
  { id: "b4", name: "Ledger", color: "blue" }, { id: "b5", name: "Helper", color: "pink" },
];
const row = (botId: string, kind: string, computerId: string | null, state: string, extra: object = {}) => ({ botId, kind, computerId, name: null, state, stateAt: state === "unknown" ? null : now - MIN, ...extra });
const botMode = params.get("bots") ?? "full";
const botRows = !full || botMode === "none" ? [] : botMode === "unknown" ? [
  row("b1", "cloud", "cloud:b1", "unknown"), row("b2", "vps", "vps:gpu/dmz-b2", "unknown", { vps: { serverId: "vps:gpu", alias: "gpu", container: "dmz-b2" } }),
] : [
  row("b1", "local", "local", "ready"), row("b2", "local", "local", "ready"), row("b3", "cloud", "cloud:b3", "asleep"),
  row("b4", "vps", "vps:gpu/dmz-b4", "ready", { vps: { serverId: "vps:gpu", alias: "gpu", container: "dmz-b4" } }), row("b5", "browser", null, "unknown"),
  ...(ten ? [row("b5", "cloud", "cloud:b5", "ready")] : []),
];
const ANSWERS: Record<string, unknown> = {
  "/api/computers/bots": { now, rows: botRows },
  "/api/auth/session": { kind: "session", id: "s1", label: "Ada’s MacBook Pro", expiresAt: 0 },
  "/api/auth/sessions": { sessions, current: null },
};
const config = {
  profile: { name: "Ada", email: "ada@example.com" }, membership: { authority: "local", pairingCodes: false }, managedPolicy: null,
  vps: { configured: full, sshAlias: params.get("vps") === "default" ? "studio-gpu" : "", memoryGb: 8, cpus: 4,
    servers: full ? [{ name: "GPU box", sshAlias: "gpu" }, ...(ten ? [{ name: "Render farm", sshAlias: "farm" }] : [])] : [] },
  ...(place === "cloud" ? { cloudHome: true } : {}),
  ...(params.get("team") === "1" ? { cloudHome: true, team: { id: "t1", name: "Acme" } } : {}),
};
const OFFICE = [
  { id: "nc_head-office01", name: "Head office", sites: ["snipeit.corp:443", "helpdesk.corp:443"], enrolled: true, online: true, reaches: ["snipeit.corp:443", "helpdesk.corp:443"] },
  { id: "nc_warehouse001", name: "Warehouse", sites: ["10.20.0.0/24:443"], enrolled: false, online: false, reaches: null },
];
const OFFICE_INSTALL = { download: "https://acme.example.test/network-connector.mjs", run: "node network-connector.mjs --cloud https://acme.example.test --code ncc_Q2xh7bTn4kVw9pLs3eRa" };
ANSWERS["/api/config"] = config;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href).pathname;
  if (path === "/api/computers/bots" && botMode === "forbidden") return Response.json({ error: "forbidden" }, { status: 403 });
  if (path.startsWith("/api/auth/sessions/") && init?.method === "DELETE") { sessions.splice(sessions.findIndex((one) => path.endsWith(`/${one.id}`)), 1); return Response.json({ ok: true }); }
  if (path === "/api/auth/sessions") return Response.json({ sessions, current: null });
  if (path === "/api/network-connectors" && init?.method === "POST") return Response.json({ connector: OFFICE[0], install: OFFICE_INSTALL }, { status: 201 });
  if (path === "/api/network-connectors") return Response.json({ connectors: OFFICE });
  if (path.startsWith("/api/network-connectors/") && path.endsWith("/code")) return Response.json({ connector: OFFICE[1], install: OFFICE_INSTALL });
  if (path in ANSWERS) return Response.json(ANSWERS[path]);
  return Response.json({ error: "not in the preview" }, { status: 404 });
};

const state = { ...initialState, bots: BOTS as never, config: config as never, appSettingsOpen: true, appSettingsSection: (params.get("page") ?? "devices") as "devices" };
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <StoreContext.Provider value={{ state, dispatch: () => {} } as never}>
      <div className="min-h-screen bg-app" />
      <SettingsModal />
    </StoreContext.Provider>
  </StrictMode>,
);

const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();
const after = (ms: number, run: () => void) => window.setTimeout(run, ms);
const select = params.get("select");
if (select) after(900, () => {
  click(`[data-device-node="${select}"]`);
  after(300, () => { document.querySelector("[data-device-actions]")?.closest("[data-device-row]")?.scrollIntoView({ block: "start" }); document.body.dataset.shotReady = ""; });
});
const office = params.get("office");
if (office) after(1200, () => {
  const section = document.querySelector("[data-settings-block=office-network]");
  section?.scrollIntoView({ block: "start" });
  if (office === "add") section?.querySelector<HTMLElement>("[data-settings-actions] button")?.click();
  if (office === "install") section?.querySelector<HTMLElement>("[data-office-connector=nc_warehouse001] button")?.click();
  after(400, () => section?.scrollIntoView({ block: "start" }));
});
