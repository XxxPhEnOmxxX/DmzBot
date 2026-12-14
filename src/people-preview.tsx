// Dev-only: what server mode adds for people, with the real components and made-up answers, served at /people-preview.html;
// not in the packaged app. Every request is answered here, nothing leaves the page.
// ?view=access|owner|presence &skin=midnight|daylight &lang=pt-br &long=1 (names of 40 characters)
//  &state=loading|empty|error|saving|saved|many (access) &mode=narrow (a 390px column)
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { PersonAccessSection } from "./components/bot-settings/PersonAccessSection";
import { OwnerPicker } from "./components/TeamOwner";
import { ThreadPresenceFaces } from "./components/TeamPresence";
import { reloadIdentity } from "./identity/use-identity";
import { loadLocale } from "./lib/i18n";
import { applySkinChoice, SKIN_IDS, type SkinId } from "./lib/skins";
import { initialState, StoreContext, type AppState, type Bot } from "./state/store";
import { applyPresenceFrame } from "./state/team-presence";
import { retryTeamPeople } from "./state/team-people";
import "./styles.css";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "access";
const state = params.get("state") ?? "";
const long = params.get("long") === "1";
const skin = params.get("skin") ?? "midnight";
applySkinChoice(SKIN_IDS.includes(skin as SkinId) ? (skin as SkinId) : "midnight");
await loadLocale(params.get("lang") ?? "en");

const NAMES = ["Ada Lovelace", "Bia Andrade", "Caio Menezes", "Dara Okonkwo", "Elis Tanaka", "Fábio Ribeiro", "Gaia Lindqvist", "Hugo Barros"];
const longName = "Maria Fernanda de Albuquerque Nogueira S".slice(0, 40);
const named = (index: number) => (long && index === 1 ? longName : NAMES[index]!);
const key = (index: number) => `p_${String.fromCharCode(65 + index)}${"AbCdEfGhIjKlMnOpQrStUv".slice(0, 21)}`;
const count = state === "many" ? 40 : state === "empty" ? 1 : 8;
const PEOPLE = Array.from({ length: count }, (_, index) => ({
  key: key(index % 26) + (index >= 26 ? String(index) : ""), name: index < 8 ? named(index) : `${NAMES[index % 8]} ${index}`,
  email: `person${index}@acme.test`, here: index === 2 || index === 3,
}));
const MINE = { person: { id: "u0", email: PEOPLE[0]!.email, name: PEOPLE[0]!.name }, permissions: ["bots.manage", "bots.create"], profile: { id: "p", name: "Manager" } };

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  if (!url.startsWith("/api/")) return realFetch(input, init);
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (url.startsWith("/api/identity/me")) return json(200, MINE);
  if (url.startsWith("/api/team/people")) {
    if (state === "loading") return new Promise<Response>(() => {});
    return state === "error" ? json(500, { error: "unavailable" }) : json(200, { people: PEOPLE });
  }
  if (url.includes("/access") && init?.method === "PUT") {
    if (state === "saving") return new Promise<Response>(() => {});
    return json(200, { bot: {} });
  }
  if (url.includes("/reports-to")) return json(200, { bot: {} });
  return json(200, { items: [], ok: true });
};

const bot = {
  id: "payroll", name: "Payroll", title: "", description: "", notifications: true, color: "teal", unread: false, messages: [], threadId: "main",
  modelSelection: { instanceId: "claude", model: "claude-opus-5-5" }, createdBy: PEOPLE[0]!.key, access: { everyone: "none", people: state === "empty" ? {} : { [PEOPLE[1]!.key]: "chat", [PEOPLE[2]!.key]: "edit" } },
} as unknown as Bot;
const store = { state: { ...initialState, bots: [bot] } as AppState, dispatch: () => {} };

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="bg-app p-6 text-ink" style={{ width: params.get("mode") === "narrow" ? 390 : 720, minHeight: "100vh" }}>{children}</div>;
}

function Preview() {
  useEffect(() => {
    void reloadIdentity().then(() => retryTeamPeople());
    if (view === "presence") window.setTimeout(() => applyPresenceFrame({ kind: "thread.presence", threadId: "main", people: [PEOPLE[2]!.email, PEOPLE[3]!.email, PEOPLE[4]!.email] }), 300);
  }, []);
  if (view === "owner") return <Frame><OwnerPicker target={{ botId: "payroll", current: PEOPLE[1]!.key, x: 40, y: 40 }} onClose={() => {}} /></Frame>;
  if (view === "presence") return <Frame><div className="flex items-center justify-between rounded-xl border border-hairline/40 bg-card p-4"><span>Payroll</span><ThreadPresenceFaces threadId="main" /></div></Frame>;
  return <Frame><PersonAccessSection bot={bot} /></Frame>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><StoreContext.Provider value={store as never}><Preview /></StoreContext.Provider></StrictMode>);
