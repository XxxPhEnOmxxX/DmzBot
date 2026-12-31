// Dev-only: the Studio's tree with made-up organisations at /studio-preview.html.
// ?size=30|300|1200 &skin=midnight|daylight &lang=pt-br &mode=simple|advanced &look=structure|resources|links|activity|demands|operation
// &state=missing|company|people (the people no unit shows, opened) &list=1 (the list) &long=1 &dir=rtl &at=company/people:others (a place to go to) &scale=0.6 (the first zoom; left out, everything fits)
// &open=b0:tools,b1:card (what is open on which bot; the menu of a bot opens its card) &fails=links (that one does not draw)
// &new=1|filled|refused|sent (the window of a new person, opened from a unit)
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Settings } from "lucide-react";
import type { BotShow } from "./components/studio/BotNode";
import { createStudioConfig, goToConfig, useConfigLayers, useUnsavedGuard } from "./components/studio/open/studio-config";
import { useStudioMoves } from "./components/studio/StudioMoves";
import { StudioList } from "./components/studio/StudioList";
import { NewPersonModal } from "./components/studio/people/NewPersonModal";
import { StudioTopBar } from "./components/studio/StudioTopBar";
import { WorkViews } from "./components/studio/StudioViews";
import { workAnswer } from "./studio-preview-work";
import { isWorkLook } from "./lib/studio/detail";
import { StudioTreeView } from "./components/studio/StudioTreeView";
import { useEscapeLayers } from "./components/studio/use-escape-layers";
import { useStudioFocus } from "./components/studio/use-studio-focus";
import type { StudioTarget } from "./components/studio/use-tree-keys";
import { loadLocale } from "./lib/i18n";
import { setAdvancedMode } from "./lib/interface-mode";
import { MASCOT_COLOR_NAMES } from "./lib/mascot";
import type { Bot } from "./state/store";
import { applySkinChoice, SKIN_IDS } from "./lib/skins";
import { createCamera } from "./lib/studio/camera";
import type { StudioLook } from "./lib/studio/detail";
import type { BotState } from "./lib/studio/bot-state";
import type { Happening } from "./lib/studio/happenings";
import { studioFixture, withPeople } from "./lib/studio/fixtures";
import type { Handed } from "./lib/studio/lines";
import type { OpenedChoice } from "./lib/studio/opened";
import { FAMILIES, type OpenWhat } from "./lib/studio/config/open-nodes";
import { buildTree, type TreeNode } from "./lib/studio/tree";
import { previewBot, previewOpen, PreviewStore } from "./studio-preview-open";
import "./styles.css";

const params = new URLSearchParams(location.search);
const size = ([30, 300, 1200] as const).find((one) => String(one) === params.get("size")) ?? 30;
const advanced = params.get("mode") !== "simple", scenario = params.get("state");
const LOOKS = ["structure", "resources", "links", "activity", "demands", "operation"] as const satisfies readonly StudioLook[];
const LONG = "Conciliação de títulos em aberto com o extrato do banco e o sistema de contas SA";
const STATES: readonly [BotState, string?][] = [
  ["ready"], ["working", "Conferindo o extrato de dezembro"], ["needs-you", "Posso enviar a ordem de serviço?"], ["ready", "A versão 4.2 passou nos testes."], ["failed"], ["waiting-bot"], ["thinking"], ["writing"], ["done"], ["paused"],
];

function fixture() {
  const made = studioFixture(size);
  const named = params.get("long") === "1" ? { ...made, nodes: made.nodes.map((node, at) => (at % 2 ? { ...node, name: LONG } : node)), items: made.items.map((item, at) => (at % 2 ? { ...item, name: LONG } : item)) } : made;
  if (scenario === "company") return { ...named, nodes: named.nodes.slice(0, 1), places: [], items: [], links: [] };
  if (scenario === "people") return withPeople(named);
  return scenario === "missing" ? { ...named, items: named.items.filter(({ family }) => family !== "skill"), unavailable: ["skill"] } : named;
}
const read = fixture();
const SWITCHES: Record<string, string> = { mcp: "set_bot_servers", app: "set_bot_app", skill: "set_bot_skill" };
/** Whoever looks arranges everything and answers for every unit but the third. */
const view = { ...read, nodes: read.nodes.map((node, at) => ({ ...node, ...(node.id === "bot:b1" && { asks: 3 }), can: [
  ...(node.kind === "person" ? [] : [{ op: "arrange", allowed: true }]), ...(node.kind === "bot" ? [{ op: "move_bot", allowed: true }] : []),
  ...(node.kind === "unit" || node.kind === "company" ? [at === 3 ? { op: "receive_bot", allowed: false, reason: "manages-group" } : { op: "receive_bot", allowed: true }] : []),
] })), items: read.items.map((item, at) => ({ ...item, can: SWITCHES[item.family] ? [{ op: SWITCHES[item.family]!, allowed: at % 5 !== 3, ...(at % 5 === 3 && { reason: "manages-bot" }) }] : [] })) };
const line = (family: string, text: string) => ({ family, meaning: "granted", text });
const ANSWERS: Record<string, object> = {
  "/api/studio/preview": { mark: "m", confirm: true, lines: ["Põe o bot no setor."], shown: [], gains: [line("mcp", "Passa a valer para o bot: as ferramentas de \"Planilha de títulos\"."), line("people", "Quem é do setor passa a conversar com o bot.")], losses: [line("app", "Deixa de valer para o bot: o app \"Agenda compartilhada\".")], hidden: true, stays: "O que foi dado ao próprio bot vai com ele.", undoable: true },
  "/api/studio/apply": { change: "c1", undoable: true }, "/api/studio/changes/c1/undo": {},
};
const adding = params.get("new");
if (adding) Object.assign(ANSWERS, {
  "/api/identity/me": { person: { id: "me", email: "eu@empresa.example", name: "Eu", profile: { id: "admin", kind: "admin", name: "Admin" } }, permissions: ["people.manage", "org.manage"] },
  "/api/org": { version: 1, structure: true, reach: "open", units: [["buy", null, "Compras"], ["desk", "buy", "Cotações e fornecedores"], ["law", null, "Jurídico"]].map(([id, parentId, name]) => ({ id, parentId, name, label: "", defaultLevel: "chat", manages: true })) },
  "/api/identity/profiles": { profiles: ["Atendimento", "Financeiro"].map((name) => ({ id: name, name, kind: "custom", assignable: true, permissions: [] })) },
  "/api/messengers": { channels: ["Telegram da empresa", params.get("long") === "1" ? LONG : "WhatsApp de compras"].map((name) => ({ id: name, name, on: true, manages: true, own: false, links: [] })) },
  "/api/identity/invites": adding === "sent" ? { id: "p", link: "https://dmzbot.example/convite#Zk3v9QpLw0" } : {},
});
/** What a person would fill in, on the page as it is. */
async function fillIn() {
  const wait = () => new Promise((go) => setTimeout(go, 300));
  await wait();
  const email = document.querySelector<HTMLInputElement>("[data-studio-modal] input[type=email]")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(email, "bruna.compras@empresa.example");
  email.dispatchEvent(new Event("input", { bubbles: true }));
  document.querySelector<HTMLInputElement>("[data-studio-modal] input[type=checkbox]:not(:disabled)")!.click();
  await wait();
  if (adding !== "filled") document.querySelector<HTMLButtonElement>("[data-studio-modal] button[type=submit]")!.click();
}
const network = window.fetch.bind(window);
window.fetch = (input, init) => { const made = typeof input === "string" ? ANSWERS[input] ?? workAnswer(input) : null; return made ? Promise.resolve(adding === "refused" && (input as string).endsWith("/invites") ? Response.json({ error: "Já existe uma pessoa com este e-mail.", errorKey: "serverError.identity.exists" }, { status: 409 }) : Response.json(made)) : network(input, init); };
const still = () => () => {};
const bots = new Map(view.nodes.filter(({ kind }) => kind === "bot").map(({ id, name }, at): [string, BotShow] => {
  const [state, line] = STATES[at % STATES.length]!;
  return [id, { bot: { id, name, color: MASCOT_COLOR_NAMES[at % MASCOT_COLOR_NAMES.length]!, threadId: id, messages: [], unread: false } as unknown as Bot, state, line }];
}));
const named = () => [...bots.values()].flatMap(({ bot }) => (bot ? [{ id: bot.id.replace("bot:", ""), name: bot.name }] : []));

const HAPPENED: Partial<Record<BotState, Happening["kind"]>> = { "needs-you": "needs-you", failed: "failed", writing: "writing", done: "done", ready: "reply" };
let happened: readonly Happening[] = [];
const listeners = new Set<() => void>();
const happenings = { get: () => happened, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
function happen() {
  happened = happened.length ? [] : [...bots].flatMap(([botId, { state, line }], at) => (HAPPENED[state] ? [{ botId, kind: HAPPENED[state], at, until: null, text: line ?? "Tudo conferido." }] : []));
  for (const listener of listeners) listener();
}

/** The first link in force carries work; the rest goes on with none, inside a unit and between two. */
const WORK: readonly Handed[] = [...view.links.filter(({ state }) => state === "active").slice(0, 1), { from: "bot:b0", to: "bot:b3" }, { from: "bot:b0", to: "bot:b12" }, { from: "bot:b2", to: "bot:b5" }, { from: "bot:b1", to: "bot:b2", queued: true }, { from: "bot:b4", to: "bot:b1", queued: true }];

const config = createStudioConfig(), renderOpen = previewOpen(view, config);
for (const one of params.get("open")?.split(",") ?? []) {
  const [bot, what] = one.split(":") as [string, OpenWhat];
  if (what === "card" || what === "channel" || what === "unit" || what === "person" || FAMILIES.includes(what)) config.nodes.open(`bot:${bot}`, what);
}
const actionsOf = ({ id, kind }: TreeNode) => (kind === "bot" ? [{ icon: Settings, label: "Configurar", onClick: () => config.nodes.open(id, "card") }] : []);

const OTHERS = "company/people:others", LIA = `${OTHERS}/person:o0`;
const OPEN_PEOPLE = [OTHERS, LIA, `${LIA}/family:person:o0:person-channel`, "company/unit:u0/bot:b0"];

function Preview() {
  const camera = useMemo(() => createCamera({ x: 0, y: 0, scale: Number(params.get("scale")) || 1 }), []);
  const [look, setLook] = useState<StudioLook>(LOOKS.find((one) => one === params.get("look")) ?? "structure");
  const [choice, setChoice] = useState<OpenedChoice>(() => new Map(scenario === "people" ? OPEN_PEOPLE.map((key) => [key, true] as const) : []));
  const [said, setSaid] = useState("");
  const tree = useMemo(() => buildTree(view), []);
  const [goTo, setGoTo] = useState<StudioTarget>();
  const { focus, chosen, point, select, preview, selection } = useStudioFocus(tree);
  const moves = useStudioMoves({ view, hold: still });
  useEscapeLayers({ ...useConfigLayers(config), preview, selection });
  useUnsavedGuard(config.drafts);
  useLayoutEffect(() => {
    Object.assign(window, { studioCamera: camera, studioConfig: config });
    if (params.has("scale")) camera.set({ x: innerWidth / 2, y: innerHeight / 2, scale: Number(params.get("scale")) });
    else setGoTo({ all: true });
    const at = params.get("at");
    if (at) setGoTo({ key: at });
  }, []);
  useEffect(() => { if (adding && adding !== "1") void fillIn(); }, []);
  const button = "ui-button ui-button-sm";
  return <main className="flex h-dvh flex-col bg-app text-ink">
    <div className="flex items-start border-b border-hairline">
      <div className="min-w-0 flex-1"><PreviewStore><StudioTopBar workLooks={["demands", "operation"]} settingsOf={previewBot(chosen.length ? tree.nodes.get(chosen.at(-1)!)?.id : [...config.nodes.all().keys()].at(-1))} onSetting={(bot, target) => goToConfig(config, `bot:${bot}`, target)} tree={tree} look={look} onLook={setLook} advanced={advanced} focus={focus} bots={bots} links={view.links} work={WORK} choice={choice} onChoice={setChoice} onSelect={select} onGo={setGoTo} /></PreviewStore></div>
      <button type="button" className={`${button} m-2`} onClick={happen}>balloons</button>
      <output className="py-3 text-[12px]">{said}</output>
    </div>
    <div className="relative min-h-0 flex-1">
      {isWorkLook(look) ? <PreviewStore><WorkViews chatOpen={false} works={{ looks: [], work: look, focus: null, bots: named(), inFocus: named().slice(0, 2) }}>{null}</WorkViews></PreviewStore> : params.get("list") === "1" ? <StudioList view={view} tree={tree} bots={bots} goTo={goTo} choice={choice} onChoice={setChoice} chosen={chosen} onChoose={({ key }) => select(key)} /> : <StudioTreeView view={view} camera={camera} look={look} bots={bots} happenings={happenings} work={WORK} focus={focus} chosen={chosen} onPoint={point} choice={choice} onChoice={setChoice} onChoose={({ key }) => select(key)} onOpen={({ name }) => setSaid(`chat: ${name}`)} goTo={goTo} moves={moves} config={config} renderOpen={renderOpen} actionsOf={actionsOf} onRetry={() => setSaid("retry")} onBackgroundClick={() => select(null)} />}
      <div className="pointer-events-none absolute inset-x-3.5 bottom-[18px] top-3 z-20 flex flex-col items-center justify-end *:pointer-events-auto">{moves.question}</div>
    </div>
    {adding && <NewPersonModal unit="desk" personOf={() => () => {}} onClose={() => setSaid("closed")} />}
  </main>;
}

setAdvancedMode(advanced);
applySkinChoice(SKIN_IDS.find((one) => one === params.get("skin")) ?? "midnight");
void loadLocale(params.get("lang") ?? "pt-br").then(() => {
  if (params.get("dir") === "rtl") document.documentElement.dir = "rtl";
  createRoot(document.getElementById("root")!).render(<Preview />);
});
