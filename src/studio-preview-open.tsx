// Dev-only: made-up insides for the nodes that open in place, on /studio-preview.html.
import { useState } from "react";
import type { StudioItem, StudioView } from "../shared/studio";
import { CODES, type OpenPlace } from "./lib/studio/config/open-tree";
import { BotCard } from "./components/studio/card/BotCard";
import { ItemRow } from "./components/studio/open/ItemRow";
import { NodeModal, type ModalStep } from "./components/studio/open/NodeModal";
import { ReadingCard } from "./components/studio/open/ReadingCard";
import { draftField, type StudioConfig } from "./components/studio/open/studio-config";
import { useItemChanges } from "./components/studio/open/use-item-changes";
import { initialState, type AppState, type Bot } from "./state/store";
import { StoreContext, StoreSourceContext, type StoreSource, type StoreValue } from "./state/store-context";
import { setTeamPeople } from "./state/team-people";

const still = () => () => {};
const TEXT = "Prazos do contrato 114: entrega em 12 de janeiro, conferência em duas etapas e aviso ao responsável três dias antes.";

function Items({ view, place, config }: { view: StudioView; place: OpenPlace; config: StudioConfig }) {
  const changes = useItemChanges({ hold: still }), [read, setRead] = useState<StudioItem | null>(null), [edited, setEdited] = useState<StudioItem | null>(null), [asked, setAsked] = useState(false);
  const codes = place.what === "card" ? [] : CODES[place.what], items = view.items.filter(({ holder, family }) => holder === place.bot && codes.includes(family));
  const field = edited && draftField(place.what, edited.name), close = () => { setEdited(null); setAsked(false); };
  const steps: ModalStep[] = edited && field ? [
    { title: edited.name, body: <textarea aria-label={edited.name} className="h-64 w-full rounded-lg border border-hairline bg-inset p-3 text-[14px]" defaultValue={config.drafts.get(place.bot, field)?.text ?? TEXT} onChange={(event) => config.drafts.set(place.bot, field, { text: event.target.value })} />,
      foot: <><button type="button" className="ui-button" onClick={() => setAsked(true)}>Apagar</button><button type="button" className="ui-button ui-button-primary" onClick={() => { config.drafts.clear(place.bot, field); close(); }}>Salvar</button></> },
    ...(asked ? [{ title: `Apagar ${edited.name}?`, body: <p>O arquivo sai deste bot.</p>, foot: <button type="button" className="ui-button ui-button-primary" onClick={close}>Apagar</button> }] : []),
  ] : [];
  return <>
    {items.length ? <ul className="divide-y divide-hairline">{items.map((item) => <ItemRow key={item.id} item={item} from={view.nodes.find(({ id }) => id === item.origin.from)?.name} onOpen={() => setRead(item)} {...changes(item)} />)}</ul> : <p className="p-3 text-[13px] text-ink-secondary">Nada aqui ainda.</p>}
    {read && <ReadingCard key={read.id} title={read.name} onEdit={() => setEdited(read)} onClose={() => setRead((now) => (now === read ? null : now))}>{Array.from({ length: 12 }, (_, at) => <p key={at} className="mb-2">{TEXT}</p>)}</ReadingCard>}
    {edited && <NodeModal steps={steps} onBack={() => setAsked(false)} onClose={close} />}
  </>;
}

// ?as=owner|editor|viewer|manager on the card, whose changes are kept for as long as the page.
const as = new URLSearchParams(location.search).get("as") ?? "owner";
const ME = "p_aaaaaaaaaaaaaaaaaaaaaa";
const model = (id: string, label: string) => ({ id, label, effortLevels: ["low", "medium", "high"] });
const instances = [
  { instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", lightModel: "haiku", snapshot: { state: "available", authenticated: true }, capabilities: { agentsMcp: true, images: true, browserMcp: true, computerMcp: true }, models: { default: "opus", options: [model("opus", "Opus 5.6"), model("haiku", "Haiku 5.5")] } },
  { instanceId: "codex", driverKind: "codex", displayName: "Codex", snapshot: { state: "available", authenticated: true }, capabilities: { agentsMcp: true }, models: { default: "gpt", options: [model("gpt", "GPT-5.6")] } },
];
const cardBot = (id: string, name: string, at: number) => ({
  id, threadId: id, name, title: at === 1 ? "" : "Analista financeiro", description: at === 1 ? "" : "Confere os títulos do dia contra o extrato do banco e avisa quando algo não bate.", color: "green", notifications: true, unread: false, messages: [],
  tasks: [{ threadId: id, title: "Geral", createdAt: 1 }], modelSelection: { instanceId: "claude", model: "opus", effort: "medium" }, fallback: [{ instanceId: "codex", model: "gpt" }], approvalMode: "auto", cloudBackend: at === 2 ? "vps" : "box", busy: at === 1,
  ...(as !== "viewer" && { alwaysAllow: ["Bash(git status)", "WebFetch"], capabilityProfile: "support", toolsOff: ["images"] }), ...(at === 2 && as === "manager" && { vpsAlias: "acme-vps" }),
  ...(as === "viewer" ? { yourAccess: "view" } : { soul: "Confira cada título em duas etapas.\nNunca pague nada sem o sim do responsável.\nQuando faltar um dado, pergunte.", soulDrift: at === 2 }),
  ...(as === "editor" && { yourAccess: "edit", createdBy: "p_bbbbbbbbbbbbbbbbbbbbbb" }), ...(as === "manager" && { yourAccess: "edit", yourManage: true, settingsOnly: true }), ...(as === "owner" && { yourAccess: "edit", createdBy: ME }),
}) as unknown as Bot;

let state: AppState = initialState;
const listeners = new Set<() => void>();
const keep = (next: AppState) => { state = next; for (const listener of listeners) listener(); };
const source: StoreSource = {
  getState: () => state, subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
};
/** For who reads the store without following it. */
const whole: StoreValue = { ...source, get state() { return state; } };
const vault = { logins: [{ id: "l1", site: "banco.com.br", hosts: ["banco.com.br"], exactHost: false, username: "financeiro", hasTotp: true, source: "settings", bots: "all", createdAt: 1 }], secrets: [{ id: "s1", name: "Chave do ERP", source: "settings", bots: "all", createdAt: 1, updatedAt: 1 }] };
const profile = { id: "support", off: ["pages", "voice"], measured: true, altered: false, bots: ["a", "b", "c"].map((id) => ({ id, name: id, keeps: [] })) };
const step = (id: string, done = false) => ({ id, label: id, done, section: "identity" });
const network = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const path = typeof input === "string" ? input : "", [, id, rest = ""] = /^\/api\/bots\/([^/?]+)(\/[^?]*)?/.exec(path) ?? [], bot = state.bots.find((one) => one.id === id);
  if (path === "/api/identity/me") return Response.json({ person: { id: "p1", email: "", name: "Lia" }, permissions: as === "manager" ? ["bots.manage", "bots.trust", "providers.manage", "connectors.manage", "server.manage"] : [] });
  if (path === "/api/vault") return Response.json(vault);
  if (path.startsWith("/api/vault/") && init?.method === "DELETE") { vault.secrets = []; return Response.json({}); }
  if (path === "/api/capability-profiles") return Response.json({ profiles: [profile] });
  if (path.startsWith("/api/capability-profiles/")) { const { off } = JSON.parse(String(init?.body)) as { off: string[] | null }; Object.assign(profile, { off: off ?? ["pages", "voice"], altered: off !== null }); return Response.json({ profile }); }
  if (path.startsWith("/api/tts/voices")) return Response.json({ voices: [{ id: "marin", label: "Marin" }, { id: "cedar", label: "Cedar" }] });
  if (path.startsWith("/api/browser-sites")) return Response.json({ running: false, sites: [{ site: "banco.com.br", cookies: 3, storage: 0 }] });
  if (path.startsWith("/api/bots?")) return Response.json({ bots: state.bots });
  if (!bot) return network(input, init);
  if (rest === "/overview") return Response.json({ who: { name: bot.name, title: bot.title, blurb: "", soulLead: "" }, does: [], reaches: [], wont: ["Não age em horário marcado."], recent: [], setup: [step("identity", bot.title !== ""), step("soul", true), step("folder"), step("apps"), step("schedule", true)] });
  if (rest === "/capabilities") return Response.json({ capabilities: ["memory", "data", "research", "automations", "pages", "images", "voice"].map((one, at) => ({ id: one, on: true, tokens: 900, calls: at * 7, refused: 0 })), mcpCalls: {}, since: "2026-12-01", profile: { id: "support", off: profile.off } });
  if (rest === "/network") return Response.json(as === "manager" ? { networkAllow: ["erp.acme.com", "*.gov.br"] } : { restricted: true });
  if (rest === "/command-allowlist") return Response.json({ rules: [], supported: true, context: { providerInstanceId: "claude", cwd: "/dados/financeiro" } });
  if (rest === "/system-prompt") return Response.json({ sections: [{ id: "soul", label: "Instruções", bytes: 128, text: bot.soul ?? "" }], totalBytes: 128, approxTokens: 32 });
  if (rest === "/soul") return Response.json({ soul: bot.soul ?? "", revision: "r", bytes: 128, limit: 24_000, file: "/dados/bots/SOUL.md", drift: bot.soulDrift === true, ...(bot.soulDrift && { fileText: "Confira cada título em três etapas." }) });
  if (rest === "" && init?.method === "PATCH") {
    const patch = JSON.parse(String(init.body)) as Partial<Bot>;
    if (patch.name === "erro") return Response.json({ error: "Já existe um bot com esse nome." }, { status: 409 });
    const next = { ...bot, ...patch };
    keep({ ...state, bots: state.bots.map((one) => (one.id === id ? next : one)) });
    return Response.json({ bot: next });
  }
  return Response.json({ rows: [], revision: "r" });
};

export const previewOpen = (view: StudioView, config: StudioConfig) => {
  keep({ ...initialState, instances, config: { cacheKeepWarm: { enabled: true }, team: { id: "acme" }, features: { browser: true }, browserEngine: { kind: "engine" }, toolGroups: ["images", "pages"], tts: { provider: "openai", configured: true }, live: { configured: true, provider: "openai" }, treg: { configured: true }, box: { configured: true } }, bots: view.nodes.filter(({ kind }) => kind === "bot").map(({ id, name }, at) => cardBot(id.slice("bot:".length), name, at)) } as unknown as AppState);
  setTeamPeople({ people: [], me: { key: ME, email: "", name: "Lia", role: as === "manager" ? "admin" : "member" } as never, admin: false, needsYou: [], perPerson: true });
  return (place: OpenPlace) => {
    if (place.what === "links") throw new Error("a node that fails");
    return place.what === "card" ? <StoreContext.Provider value={whole}><StoreSourceContext.Provider value={source}><BotCard node={place.bot} view={view} config={config} hold={still} /></StoreSourceContext.Provider></StoreContext.Provider> : <Items view={view} place={place} config={config} />;
  };
};
