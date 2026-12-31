// Dev-only: made-up insides for the nodes that open in place, on /studio-preview.html.
import { useState, type ReactNode } from "react";
import type { StudioItem, StudioView } from "../shared/studio";
import { CODES, type OpenPlace } from "./lib/studio/config/open-tree";
import { BotCard } from "./components/studio/card/BotCard";
import { NewBotModal } from "./components/studio/NewBotModal";
import { LinksNode } from "./components/studio/nodes/LinksNode";
import { MemoryNode } from "./components/studio/nodes/MemoryNode";
import { ToolsNode } from "./components/studio/nodes/ToolsNode";
import { RoutinesNode } from "./components/studio/nodes/RoutinesNode";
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
  const codes = place.what === "card" || place.what === "channel" || place.what === "unit" || place.what === "person" ? [] : CODES[place.what], items = view.items.filter(({ holder, family }) => holder === place.bot && codes.includes(family));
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

// ?as=owner|editor|viewer|manager on the card and the memory, whose changes are kept for as long as the page.
const as = new URLSearchParams(location.search).get("as") ?? "owner";
const ME = "p_aaaaaaaaaaaaaaaaaaaaaa";
const model = (id: string, label: string) => ({ id, label, effortLevels: ["low", "medium", "high"] });
const instances = [
  { instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", lightModel: "haiku", snapshot: { state: "available", authenticated: true }, capabilities: { agentsMcp: true, images: true, browserMcp: true, computerMcp: true }, models: { default: "opus", options: [model("opus", "Opus 5.6"), model("haiku", "Haiku 5.5")] } },
  { instanceId: "codex", driverKind: "codex", displayName: "Codex", snapshot: { state: "available", authenticated: true }, capabilities: { agentsMcp: true }, models: { default: "gpt", options: [model("gpt", "GPT-5.6")] } },
];
const cardBot = (id: string, name: string, at: number) => ({
  id, threadId: id, name, title: at === 1 ? "" : "Analista financeiro", description: at === 1 ? "" : "Confere os títulos do dia contra o extrato do banco e avisa quando algo não bate.", color: "green", notifications: true, unread: false, messages: [],
  tasks: [{ threadId: id, title: "Geral", createdAt: 1, usage: { input: 182_000, output: 24_000, cachedInput: 90_000, costUsd: 3.42, turns: 58 } }], modelSelection: { instanceId: "claude", model: "opus", effort: "medium" }, fallback: [{ instanceId: "codex", model: "gpt" }], approvalMode: "auto", cloudBackend: at === 2 ? "vps" : "box", busy: at === 1,
  ...(as !== "viewer" && { access: { everyone: "view", people: { p_cccccccccccccccccccccc: "edit", p_dddddddddddddddddddddd: "chat" } } }),
  ...(as !== "viewer" && { alwaysAllow: ["Bash(git status)", "WebFetch"], capabilityProfile: "support", toolsOff: ["images"] }), ...(at === 2 && as === "manager" && { vpsAlias: "acme-vps" }),
  ...(as === "viewer" ? { yourAccess: "view" } : { soul: "Confira cada título em duas etapas.\nNunca pague nada sem o sim do responsável.\nQuando faltar um dado, pergunte.", soulDrift: at === 2 }),
  ...(as === "editor" && { yourAccess: "edit", createdBy: "p_bbbbbbbbbbbbbbbbbbbbbb" }), ...(as === "manager" && { yourAccess: "edit", yourManage: true, settingsOnly: true }), ...(as === "owner" && { yourAccess: "edit", createdBy: ME }),
}) as unknown as Bot;

let state: AppState = initialState;
const listeners = new Set<() => void>();
const keep = (next: AppState) => { state = next; for (const listener of listeners) listener(); };
const source: StoreSource = {
  getState: () => state, subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  dispatch: (action) => { if (action.type === "configStatus") keep({ ...state, config: action.config }); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
};
/** For who reads the store without following it. */
const whole: StoreValue = { ...source, get state() { return state; } };
const vault = { logins: [{ id: "l1", site: "banco.com.br", hosts: ["banco.com.br"], exactHost: false, username: "financeiro", hasTotp: true, source: "settings", bots: "all", createdAt: 1 }], secrets: [{ id: "s1", name: "Chave do ERP", source: "settings", bots: "all", createdAt: 1, updatedAt: 1 }] };
const profile = { id: "support", off: ["pages", "voice"], measured: true, altered: false, bots: ["a", "b", "c"].map((id) => ({ id, name: id, keeps: [] })) };
const PEOPLE = [["p_cccccccccccccccccccccc", "Ana Prado"], ["p_dddddddddddddddddddddd", "Bruno Teixeira"], ["p_eeeeeeeeeeeeeeeeeeeeee", "Carla Nunes"]].map(([key, name]) => ({ key: key!, name: name!, email: `${name!.split(" ")[0]!.toLowerCase()}@acme.example`, role: "member" }));
let operators = [`person:${PEOPLE[0]!.key}`], units: object[] = [];
const DAY = 86_400_000, memory: Record<string, string> = { "MEMORY.md": "# Rotina\n- Pagar às sextas.\n- Conferir em duas etapas.", "memory/prazos.md": TEXT, "memory/fornecedores.md": "Acme: boleto no dia 10.", "memory/log/2026-12-27.md": "Conferi três títulos.", "memory/log/2026-12-26.md": "Avisei o responsável." };
let notes = "Falta o orçamento da Acme.", rooms = false;
/** ?meanwhile=1: the bot writes in a file right after it is read, so that saving finds the change. */
const meanwhile = new URLSearchParams(location.search).get("meanwhile") === "1";
const stamp = (text: string) => String(text.length) + text.slice(0, 12), heavy = { sections: [{ id: "soul", label: "Instruções", bytes: 128, text: "" }], totalBytes: 128, approxTokens: 32, heavy: true };
function memoryAnswer(rest: string, path: string, init?: RequestInit): Response {
  const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) as { text: string; path: string; expectedHash: string } : null, at = body?.path ?? new URL(path, location.href).searchParams.get("path") ?? "MEMORY.md";
  const list = (log: boolean) => Object.keys(memory).filter((one) => one !== "MEMORY.md" && one.startsWith("memory/log/") === log).map((one, index) => ({ path: one, name: one.split("/").at(-1), bytes: memory[one]!.length, modifiedAt: Date.now() - (index + 1) * DAY }));
  const overview = () => ({ botId: "", workspacePath: "/dados/bots/financeiro", index: { lines: 171, bytes: 9_400, maxLines: 200, maxBytes: 24_000, loadedLines: 171, loadedBytes: 9_400, truncated: false, hash: "" }, topics: list(false), logs: list(true) });
  const doc = (one: string) => ({ path: one, text: memory[one] ?? "", hash: stamp(memory[one] ?? ""), exists: one in memory });
  if (rest.startsWith("/memory/thread/")) {
    if (method === "PUT") { if (body!.expectedHash !== stamp(notes)) return Response.json({ current: notes, currentHash: stamp(notes) }, { status: 409 }); notes = body!.text; }
    return Response.json({ path: "thread", text: notes, hash: stamp(notes), exists: true, scoped: true });
  }
  if (rest === "/memory") return Response.json(overview());
  if (rest === "/memory/upkeep") return Response.json({ enabled: true, modelSteps: true, memoryModel: { instanceId: "claude" }, lastTidy: { at: Date.now() - DAY, expired: 2, duplicates: 1, superseded: 0, deferred: 0, contradictionsChecked: true }, lastCapture: { at: Date.now() - DAY / 4, added: 3 } });
  if (rest === "/memory/tidy") return Response.json({ report: { at: Date.now(), expired: 0, duplicates: 2, superseded: 0, deferred: 0, contradictionsChecked: true }, overview: overview() });
  if (rest === "/memory/journal") return Response.json({ entries: [{ id: "j1", at: Date.now() - DAY, botId: "", path: "memory/prazos.md", actor: "bot", via: "turn", kind: "edited", beforeHash: "a", afterHash: "b", diff: "-Três dias antes\n+Cinco dias antes", added: 1, removed: 1, canRevert: true }, { id: "j2", at: Date.now() - 2 * DAY, botId: "", path: "MEMORY.md", actor: "upkeep", via: "tidy", kind: "edited", beforeHash: "a", afterHash: "b", diff: "", added: 0, removed: 2, canRevert: false, revertUnavailableReason: "" }] });
  if (rest.endsWith("/revert")) return Response.json({ ...doc("memory/prazos.md"), overview: overview() });
  if (method === "DELETE") { delete memory[at]; return Response.json({ overview: overview() }); }
  if (method === "PUT") {
    if (body!.expectedHash !== doc(at).hash) return Response.json({ current: doc(at).text, currentHash: doc(at).hash }, { status: 409 });
    memory[at] = body!.text;
    return Response.json({ ...doc(at), overview: overview() });
  }
  const read = doc(at);
  if (meanwhile && at in memory) memory[at] += "\nNota nova. (bot)";
  return Response.json(read);
}
const APPS = ["slack", "gmail", "github", "googlesheets"], ACCOUNTS = [{ id: "ca_1", name: "Vendas" }, { id: "ca_2", name: "Compras" }];
const HOUR = 3_600_000, given = { classes: ["write"], native: "refused", outside: "refuse" };
const routinesOf = (botId: string): AppState["routines"] => [
  { id: "r0", name: "Resumo dos títulos do dia", schedule: { type: "daily", time: "08:00", weekdays: [1, 2, 3, 4, 5] }, enabled: true, nextRunAt: Date.now() + HOUR },
  { id: "r1", name: "Conferir o extrato do banco contra os boletos lançados no ERP", schedule: { type: "daily", time: "18:30", weekdays: [0, 1, 2, 3, 4, 5, 6] }, enabled: true, nextRunAt: Date.now() + 9 * HOUR, failureStreak: 3 },
  { id: "r2", name: "Cobrar aprovações paradas", schedule: { type: "daily", time: "14:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, enabled: false, nextRunAt: null },
  { id: "r3", name: "Fechamento do mês", schedule: { type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, enabled: false, nextRunAt: null, heldFor: "no_engine", contentHidden: true, authorName: "Ana Prado" },
].map((one) => ({ prompt: "Liste os títulos que vencem hoje, confira cada um contra o extrato e avise o que não bate.", target: "bot", botId, runOn: "server", durationMinutes: 30, createdAt: 1, updatedAt: 1, ...one })) as never;
const runsOf = (botId: string): AppState["routineRuns"] => [["n0", "r0", "completed", 2], ["n1", "r1", "failed", 5], ["n2", "r0", "completed", 26], ["n3", "r0", "failed", 50]].map(([id, routineId, status, ago]) => {
  const at = Date.now() - Number(ago) * HOUR;
  return { id, routineId, routineName: "Resumo", botId, target: "bot", runOn: "server", status, manual: false, scheduledFor: at, createdAt: at, startedAt: at, finishedAt: at + 48_000, ...(status === "failed" ? { error: "O extrato do banco não abriu." } : { output: "Três títulos vencem hoje. Todos batem com o extrato." }) };
}) as never;
const linkEnd = (kind: string, name: string, more: object = {}) => ({ kind, name, mine: false, ...more });
let links = [
  { id: "l0", from: linkEnd("group", "Compras", { scope: "people" }), can: ["ask", "work"], standing: { status: "active" }, actions: ["pause", "end"], files: ["prazos-de-pagamento.pdf", "fornecedores.csv"], history: true, lastUsedAt: Date.now() - HOUR },
  { id: "l1", from: linkEnd("bot", "Estoque"), can: ["ask"], standing: { status: "paused", reason: "paused" }, actions: ["resume", "end"], history: true },
  { id: "l2", from: linkEnd("group", "Vendas", { scope: "bots-coordinator" }), can: ["ask", "notify"], standing: { status: "pending", reason: "awaiting-grant" }, actions: ["accept", "limit", "end"], exchange: true, history: true },
].map((one) => ({ side: "mine", reads: [], rounds: 3, expiresAt: null, ...one }));
function linksAnswer(path: string, botId: string, init?: RequestInit): Response {
  const [, id, action] = /^\/api\/agent-links\/([^/]+)\/([^/]+)$/.exec(path) ?? [];
  if (id === "askers") return Response.json({ groups: [{ id: "g1", name: "Fiscal" }], bots: [{ id: "b9", name: "Contratos" }], people: PEOPLE.map(({ key, name }) => ({ id: key, name })) });
  if (action === "exchange") return Response.json({ entries: [{ at: Date.now() - HOUR, request: "Quais títulos da Acme vencem nesta semana?", answer: "Dois: um no dia 10 e outro no dia 12." }, { at: Date.now() - DAY, request: "O boleto 4821 foi pago?" }] });
  if (action === "requests") return Response.json({ requests: [{ at: Date.now() - HOUR, from: "Compras", state: "answered", sent: 1 }, { at: Date.now() - DAY, from: "Compras", state: "unanswered", refused: 2 }] });
  if (init?.method === "POST" && action) {
    const change = init.body ? JSON.parse(String(init.body)) as { dropFile?: { at: number } } & object : {}, { dropFile, ...terms } = change;
    links = links.flatMap((one) => one.id !== id ? [one] : action === "end" ? [] : [{ ...one, ...terms,
      ...(dropFile && { files: one.files?.filter((_, at) => at !== dropFile.at) }), ...(action === "pause" && { standing: { status: "paused", reason: "paused" }, actions: ["resume", "end"] }),
      ...(["resume", "accept", "approve"].includes(action) && { standing: { status: "active" }, actions: ["pause", "end"] }) } as (typeof links)[number]]);
    return Response.json({});
  }
  return Response.json({ links: as === "viewer" ? [] : links.map((one) => ({ ...one, to: { kind: "bot", name: "Financeiro", botId, mine: true } })), outside: as === "viewer" ? [] : [{ kind: "agent", botId, bot: "Financeiro", name: "Agente do ERP", responsible: "Ana Prado" }, { kind: "api", botId, bot: "Financeiro", stopped: true }] });
}
const step = (id: string, done = false) => ({ id, label: id, done, section: "identity" });
const network = window.fetch.bind(window);
/** What a bot has connected and what it is missing, as GET /api/bots/:id/connections answers. */
const connected = () => ({
  items: ([["memory", "minimum"], ["conversations", "minimum"], ["cards", "minimum"], ["web", "own", "Web"], ["email", "none", "E-mail"], ["browser", "none", "Navegador"], ["subagents", "engine", "Subagentes"], ["voice", "blocked", "Voz"], ["computer", "none", "Computador"], ["dmzbot-docs", "none", "Habilidade de documentação do DmzBot"], ["social-posts", "own", "Habilidade de prévia de posts"]] as const).map(([id, origin, name]) =>
    ({ id, origin, ...(name && { name }), on: origin === "minimum" || origin === "own" || origin === "engine", can: as !== "viewer" && (id === "memory" || origin === "own" || (origin === "none" && id !== "computer") || (origin === "blocked" && as === "manager")) })),
  requests: [
    { item: "email", name: "E-mail", origin: "bot", reason: "preciso mandar o pedido de cotação aos três fornecedores", may: true },
    { item: "computer", name: "Computador", origin: "bot", forgotten: true, may: false, who: "trust" },
    { item: "browser", name: "Navegador", origin: "model", model: "inbox", may: true },
  ],
});
window.fetch = async (input, init) => {
  const path = typeof input === "string" ? input : "", [, id, rest = ""] = /^\/api\/bots\/([^/?]+)(\/[^?]*)?/.exec(path) ?? [], bot = state.bots.find((one) => one.id === id);
  if (path === "/api/identity/me") return Response.json({ person: { id: "p1", email: "", name: "Lia" }, permissions: as === "manager" ? ["bots.manage", "bots.trust", "providers.manage", "connectors.manage", "server.manage", "webhooks.create", "usage.manage", "routines.create"] : as === "viewer" ? [] : ["webhooks.create", "routines.create"] });
  if (path.startsWith("/api/agent-links")) return linksAnswer(path, "b0", init);
  if (path.endsWith("/mandate")) return Response.json(path.includes("/r3/") ? { responsible: { name: "Ana Prado", you: false } } : { mandate: given, responsible: { name: "Lia", you: true }, able: { classes: true, native: true, botAsksFirst: false }, bot: "b0" });
  if (path.startsWith("/api/routines/") && init?.method === "PATCH") {
    const routine = { ...state.routines.find(({ id: one }) => path.endsWith(one))!, ...JSON.parse(String(init.body)) as object, updatedAt: Date.now() };
    keep({ ...state, routines: state.routines.map((one) => (one.id === routine.id ? routine : one)) });
    return Response.json({ routine });
  }
  if (path === "/api/vault") return Response.json(vault);
  if (/^\/api\/bots\/[^/]+\/connections$/.test(path)) return Response.json(connected());
  if (path.includes("/connection-requests/")) return Response.json({});
  if (path === "/api/bot-models") return Response.json({ models: [{ id: "new", kind: "new" }, { id: "inbox", kind: "ready" }] });
  if (path.startsWith("/api/new-bot?")) return Response.json({ apps: [], mcp: [{ name: "Planilha de fornecedores", on: true, released: true }], born: path.endsWith("inbox") ? { connected: ["email", "web", "social-posts"], missing: [{ item: "computer", because: "computer", who: "bots.trust" }, { item: "app:gmail", because: "resource", who: "connectors.manage" }] } : { connected: [], missing: [] } });
  if (path === "/api/bot-defaults") return Response.json({ defaults: { profile: {}, memory: {}, skills: [], routines: [] }, modelSelection: { instanceId: "claude", model: "opus" }, suggestedName: "Cotações" });
  if (path === "/api/studio/preview") return Response.json({ mark: "m", confirm: true, lines: ["Financeiro passa a ter isto. Vale a partir da próxima mensagem, em todas as conversas dele."], shown: [], gains: [], losses: [], hidden: false, undoable: true });
  if (path.startsWith("/api/vault/") && init?.method === "DELETE") { vault.secrets = []; return Response.json({}); }
  if (path === "/api/capability-profiles") return Response.json({ profiles: [profile] });
  if (path.startsWith("/api/capability-profiles/")) { const { off } = JSON.parse(String(init?.body)) as { off: string[] | null }; Object.assign(profile, { off: off ?? ["pages", "voice"], altered: off !== null }); return Response.json({ profile }); }
  if (path.startsWith("/api/tts/voices")) return Response.json({ voices: [{ id: "marin", label: "Marin" }, { id: "cedar", label: "Cedar" }] });
  if (path.startsWith("/api/browser-sites")) return Response.json({ running: false, sites: [{ site: "banco.com.br", cookies: 3, storage: 0 }] });
  if (path === "/api/org") return Response.json({ version: 1, structure: as === "manager", reach: "all", units, movable: as === "manager" ? state.bots.map((one) => ({ id: one.id, name: one.name, unitId: one.unitId ?? null })) : [] });
  if (path === "/api/webhooks") return Response.json({ webhooks: state.webhooks, attempts: state.webhookAttempts, ingress: { available: true } });
  if (path.startsWith("/api/webhooks/")) { const next = { ...state.webhooks[0]!, ...JSON.parse(String(init?.body)) as object }; keep({ ...state, webhooks: [next, ...state.webhooks.slice(1)] }); return Response.json({ webhook: next }); }
  if (path.startsWith("/api/bots?")) return Response.json({ bots: state.bots });
  if (path === "/api/config") { if (init?.method === "PATCH") rooms = !rooms; return Response.json({ ...state.config, features: { ...state.config?.features, roomMemoryCapture: rooms } }); }
  if (path.startsWith("/api/connectors") || path === "/api/mcp/servers") {
    if (as !== "manager") return Response.json({ error: "forbidden: your profile does not include connectors.manage" }, { status: 403 });
    const accounts = ACCOUNTS.map(({ id: one, name }) => ({ id: one, alias: name, status: "ACTIVE" }));
    return Response.json({ configured: true, servers: [], services: path.endsWith("/tools") ? { slack: [{ name: "SLACK_SEND_MESSAGE" }, { name: "SLACK_LIST_CHANNELS" }] } : Object.fromEntries(APPS.map((slug) => [slug, { connected: true, accounts }])) });
  }
  if (path === "/api/email") return Response.json({ state: "connected" });
  if (!bot) return network(input, init);
  if (rest === "/resources") return Response.json({ mcp: [], apps: APPS.map((slug) => ({ slug, released: true, on: true, level: "write", everyAccount: true, accounts: ACCOUNTS })) });
  if (rest.startsWith("/memory")) return memoryAnswer(rest, path, init);
  if (rest === "/access") { const next = { ...bot, access: (({ seen: _seen, ...access }) => access)(JSON.parse(String(init?.body)) as NonNullable<Bot["access"]> & { seen: unknown }) }; keep({ ...state, bots: state.bots.map((one) => (one.id === id ? next : one)) }); return Response.json({ bot: next }); }
  if (rest === "/operators") { if (init?.method === "PUT") operators = (JSON.parse(String(init.body)) as { operators: string[] }).operators; return Response.json({ operators: operators.map((key) => ({ key, name: PEOPLE.find((one) => key.endsWith(one.key))?.name ?? "" })), mayChange: as === "manager", ...(as === "manager" && { connectable: [] }) }); }
  if (rest.startsWith("/bot-api")) return Response.json({ enabled: true, url: "https://acme.example/hooks/api/bots/financeiro/messages", canTakeCalls: true, canManage: as !== "viewer", mayActAsOwner: as === "owner", callCount: 12, lastCalledAt: Date.now() - 3_600_000, calls: [], ...(rest.endsWith("/new-key") && { key: "chave-de-exemplo-da-previa" }) });
  if (rest === "/library") return Response.json({ pages: [{ threadId: bot.threadId, messageId: "m1", at: 5, title: "Conciliação de dezembro", url: "https://acme.example/p/1" }], apps: [{ threadId: bot.threadId, messageId: "m2", at: 4, title: "Calculadora de juros" }], files: [{ threadId: bot.threadId, messageId: "m3", at: 3, attachments: [{ path: "/dados/titulos-em-aberto-2026-12.xlsx", kind: "file" }], links: [] }], folderFiles: [{ threadId: bot.threadId, path: "/dados/rascunho.txt", at: 6 }] });
  if (rest === "/history" && !path.includes("view=")) return Response.json({ rows: [["soul", "Mudou as instruções", true], ["model", "Trocou o modelo para Opus"], ["soul", "Escreveu as instruções"]].map(([field, summary, canRestore], at) => ({ id: `h${at}`, at: Date.now() - (at + 1) * 86_400_000, actor: "Lia", via: "web", field, summary, canRestore })), revision: "r" });
  if (rest === "/overview") return Response.json({ who: { name: bot.name, title: bot.title, blurb: "", soulLead: "" }, does: [], reaches: [], wont: ["Não age em horário marcado."], recent: [{ at: Date.now() - 86_400_000, summary: "Mudou as instruções" }, { at: Date.now() - 172_800_000, summary: "Trocou o modelo para Opus" }], setup: [step("identity", bot.title !== ""), step("soul", true), step("folder"), step("apps"), step("schedule", true)] });
  if (rest === "/capabilities") return Response.json({ capabilities: ["memory", "data", "research", "automations", "pages", "images", "voice"].map((one, at) => ({ id: one, on: true, tokens: 900, calls: at * 7, refused: 0 })), mcpCalls: {}, since: "2026-12-01", profile: { id: "support", off: profile.off } });
  if (rest === "/network") return Response.json(as === "manager" ? { networkAllow: ["erp.acme.com", "*.gov.br"] } : { restricted: true });
  if (rest === "/command-allowlist") return Response.json({ rules: [], supported: true, context: { providerInstanceId: "claude", cwd: "/dados/financeiro" } });
  if (rest === "/system-prompt") return Response.json({ ...heavy, sections: [{ ...heavy.sections[0], text: bot.soul ?? "" }] });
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

/** The made-up bots, for what asks about the one in focus from outside its node. */
export const previewBot = (node: string | null | undefined) => state.bots.find(({ id }) => `bot:${id}` === node);
export function PreviewStore({ children }: { children: ReactNode }) {
  return <StoreContext.Provider value={whole}><StoreSourceContext.Provider value={source}>{children}</StoreSourceContext.Provider></StoreContext.Provider>;
}

export const previewOpen = (view: StudioView, config: StudioConfig) => {
  units = view.nodes.filter(({ kind }) => kind === "unit").map(({ id, name }) => ({ id: id.slice(5), parentId: view.places.find(({ node }) => node === id)?.parent?.split("unit:")[1] ?? null, name, manages: as === "manager" }));
  const webhooks = ["Pedido novo no ERP", "Boleto pago"].map((name, at) => ({ id: `w${at}`, botId: "b0", name, enabled: at === 0, deliveryCount: 14 - at, createdAt: 1, updatedAt: 1, ...(at === 1 && as === "manager" && { contentHidden: true }) })) as never[];
  const webhookAttempts = [["accepted", 202, '{"pedido": 4821, "valor": 1290.5}'], ["rejected", 401, ""]].map(([outcome, statusCode, preview], at) => ({ id: `a${at}`, webhookId: "w0", receivedAt: Date.now() - at * 3_600_000, outcome, statusCode, preview })) as never[];
  keep({ ...initialState, routines: routinesOf("b0"), routineRuns: runsOf("b0"), routinesLoadState: "ready", webhooks: as === "viewer" ? [] : webhooks, webhookAttempts, webhooksLoadState: "ready", instances, config: { cacheKeepWarm: { enabled: true }, team: { id: "acme" }, features: { browser: true, singleLine: true }, browserEngine: { kind: "engine" }, toolGroups: ["images", "pages"], tts: { provider: "openai", configured: true }, live: { configured: true, provider: "openai" }, treg: { configured: true }, box: { configured: true } }, bots: view.nodes.filter(({ kind }) => kind === "bot").map(({ id, name }, at) => ({ ...cardBot(id.slice("bot:".length), name, at), unitId: view.places.find(({ node }) => node === id)?.parent?.split("unit:")[1] })) } as unknown as AppState);
  setTeamPeople({ people: PEOPLE, me: { key: ME, email: "", name: "Lia", role: as === "manager" ? "admin" : "member" } as never, admin: false, needsYou: [], perPerson: true });
  return (place: OpenPlace) => {
    if (new URLSearchParams(location.search).get("fails") === place.what) throw new Error("a node that fails");
    if (place.what === "folders" || place.what === "skills") return <Items view={view} place={place} config={config} />;
    return <StoreContext.Provider value={whole}><StoreSourceContext.Provider value={source}>
      {place.what === "card" && new URLSearchParams(location.search).has("novobot") && <NewBotModal unitId="compras" unitName="Compras" onClose={() => {}} />}
      {place.what === "card" ? <BotCard node={place.bot} view={view} config={config} hold={still} /> : place.what === "tools" ? <ToolsNode bot={place.bot} view={view} hold={still} reload={() => {}} /> : place.what === "memory" ? <MemoryNode bot={place.bot} view={view} hold={still} reload={() => {}} chatOpen={as !== "manager"} />
        : place.what === "routines" ? <RoutinesNode bot={place.bot} view={view} hold={still} reload={() => {}} /> : <LinksNode bot={place.bot} view={view} hold={still} reload={() => {}} />}
    </StoreSourceContext.Provider></StoreContext.Provider>;
  };
};
