// Dev-only: the Studio's tree with made-up organisations at /studio-preview.html.
// ?size=30|300|1200 &skin=midnight|daylight &lang=pt-br &mode=simple|advanced &look=structure|resources|links|activity
// &state=missing|company &long=1 &dir=rtl &scale=0.6 (the first zoom; left out, everything fits)
import { useLayoutEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { BotShow } from "./components/studio/BotNode";
import { StudioSearch } from "./components/studio/StudioSearch";
import { StudioTreeView } from "./components/studio/StudioTreeView";
import type { StudioTarget } from "./components/studio/use-tree-keys";
import { loadLocale } from "./lib/i18n";
import { setAdvancedMode } from "./lib/interface-mode";
import { MASCOT_COLOR_NAMES } from "./lib/mascot";
import type { Bot } from "./state/store";
import { applySkinChoice, SKIN_IDS } from "./lib/skins";
import { createCamera } from "./lib/studio/camera";
import { collapseAll, expandAll, treeAt, type StudioLook } from "./lib/studio/detail";
import type { BotState } from "./lib/studio/bot-state";
import type { Happening } from "./lib/studio/happenings";
import { studioFixture } from "./lib/studio/fixtures";
import type { OpenedChoice } from "./lib/studio/opened";
import { buildTree } from "./lib/studio/tree";
import "./styles.css";

const params = new URLSearchParams(location.search);
const size = ([30, 300, 1200] as const).find((one) => String(one) === params.get("size")) ?? 30;
const advanced = params.get("mode") !== "simple", scenario = params.get("state");
const LOOKS = ["structure", "resources", "links", "activity"] as const satisfies readonly StudioLook[];
const LONG = "Conciliação de títulos em aberto com o extrato do banco e o sistema de contas SA";
const STATES: readonly [BotState, string?][] = [
  ["ready"], ["working", "Conferindo o extrato de dezembro"], ["needs-you", "Posso enviar a ordem de serviço?"], ["ready", "A versão 4.2 passou nos testes."], ["failed"], ["waiting-bot"], ["thinking"], ["writing"], ["done"], ["paused"],
];

function fixture() {
  const made = studioFixture(size);
  const named = params.get("long") === "1" ? { ...made, nodes: made.nodes.map((node, at) => (at % 2 ? { ...node, name: LONG } : node)), items: made.items.map((item, at) => (at % 2 ? { ...item, name: LONG } : item)) } : made;
  if (scenario === "company") return { ...named, nodes: named.nodes.slice(0, 1), places: [], items: [], links: [] };
  return scenario === "missing" ? { ...named, items: named.items.filter(({ family }) => family !== "skill"), unavailable: ["skill"] } : named;
}
const view = fixture();
const bots = new Map(view.nodes.filter(({ kind }) => kind === "bot").map(({ id, name }, at): [string, BotShow] => {
  const [state, line] = STATES[at % STATES.length]!;
  return [id, { bot: { id, name, color: MASCOT_COLOR_NAMES[at % MASCOT_COLOR_NAMES.length]!, threadId: id, messages: [], unread: false } as unknown as Bot, state, line }];
}));

const HAPPENED: Partial<Record<BotState, Happening["kind"]>> = { "needs-you": "needs-you", failed: "failed", writing: "writing", done: "done", ready: "reply" };
let happened: readonly Happening[] = [];
const listeners = new Set<() => void>();
const happenings = { get: () => happened, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
function happen() {
  happened = happened.length ? [] : [...bots].flatMap(([botId, { state, line }], at) => (HAPPENED[state] ? [{ botId, kind: HAPPENED[state], at, until: null, text: line ?? "Tudo conferido." }] : []));
  for (const listener of listeners) listener();
}

function Preview() {
  const camera = useMemo(() => createCamera({ x: 0, y: 0, scale: Number(params.get("scale")) || 1 }), []);
  const [look, setLook] = useState<StudioLook>(LOOKS.find((one) => one === params.get("look")) ?? "structure");
  const [choice, setChoice] = useState<OpenedChoice>(new Map());
  const [said, setSaid] = useState("");
  const tree = useMemo(() => buildTree(view), []);
  const [goTo, setGoTo] = useState<StudioTarget>();
  const reachable = useMemo(() => treeAt(tree, { detail: 4, look, advanced }), [tree, look]);
  const fit = () => setGoTo({ all: true });
  useLayoutEffect(() => {
    Object.assign(window, { studioCamera: camera });
    if (params.has("scale")) camera.set({ x: innerWidth / 2, y: innerHeight / 2, scale: Number(params.get("scale")) });
    else fit();
  }, []);
  const button = "ui-button ui-button-sm";
  return <main className="flex h-dvh flex-col bg-app text-ink">
    <div className="flex flex-wrap items-center gap-2 border-b border-hairline p-2 text-[12px]">
      {LOOKS.map((one) => <button key={one} type="button" className={button} aria-pressed={one === look} onClick={() => setLook(one)}>{one}</button>)}
      <button type="button" className={button} onClick={fit}>fit</button>
      <button type="button" className={button} onClick={() => setChoice(expandAll(tree))}>expand</button>
      <button type="button" className={button} onClick={() => setChoice(collapseAll(tree))}>collapse</button>
      <button type="button" className={button} onClick={() => setChoice(new Map())}>follow zoom</button>
      <button type="button" className={button} onClick={happen}>balloons</button>
      <StudioSearch tree={reachable} onFind={(key) => setGoTo({ key })} />
      <output>{said}</output>
    </div>
    <div className="min-h-0 flex-1">
      <StudioTreeView view={view} camera={camera} look={look} bots={bots} happenings={happenings} choice={choice} onChoice={setChoice} onChoose={({ name }) => setSaid(name)} onOpen={({ name }) => setSaid(`chat: ${name}`)} goTo={goTo} onRetry={() => setSaid("retry")} onBackgroundClick={() => setSaid("")} />
    </div>
  </main>;
}

setAdvancedMode(advanced);
applySkinChoice(SKIN_IDS.find((one) => one === params.get("skin")) ?? "midnight");
void loadLocale(params.get("lang") ?? "pt-br").then(() => {
  if (params.get("dir") === "rtl") document.documentElement.dir = "rtl";
  createRoot(document.getElementById("root")!).render(<Preview />);
});
