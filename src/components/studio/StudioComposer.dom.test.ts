// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { buildTree } from "@/lib/studio/tree";
import { initialState, type Action, type AppState, type Bot, type Message } from "@/state/store";
import type { BotShow } from "./BotNode";

let state: AppState, viewer: string | undefined, stopLine: () => Promise<unknown>;
const dispatch = vi.fn<(action: Action) => void>();
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state, dispatch }) }));
vi.mock("@/lib/default-bot", async (original) => ({ ...await original<typeof import("@/lib/default-bot")>(), useViewerEmail: () => viewer }));
const asked = vi.fn();
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api: (path: string, init?: RequestInit) => { asked(path, init?.body); return stopLine(); } }));
const { useStudioTalk } = await import("./StudioComposer");
const { useEscapeLayers } = await import("./use-escape-layers");

const node = (id: string, name: string) => ({ id, kind: id.split(":")[0]!, name, can: [] });
const view: StudioView = {
  version: "1", root: "company", links: [], unavailable: [], items: [],
  nodes: [node("company", "Aurora"), node("unit:pay", "Contas a pagar"), node("bot:mine", "Assistente"), node("bot:led", "Conciliador"), node("bot:rev", "Revisora"), node("bot:shop", "Oficina"), node("bot:aud", "Auditor")],
  places: [{ node: "unit:pay", parent: "company" }, { node: "bot:led", parent: "unit:pay" }, { node: "bot:aud", parent: "unit:pay" }, { node: "bot:mine", parent: "company" }, { node: "bot:rev", parent: "company" }, { node: "bot:shop", parent: "company" }],
};
const tree = buildTree(view);
const keyOf = (id: string) => tree.places.get(id)![0]!;
const bot = (id: string, name: string, more: Partial<Bot> = {}) => ({ id, name, threadId: `${id}-1`, color: "green", unread: false, busy: false, title: "", description: "", notifications: true, messages: [], modelSelection: { instanceId: "t", model: "m" }, ...more }) as Bot;
const mine = bot("mine", "Assistente", { defaultBot: { person: "p_ana" } } as Partial<Bot>);

let container: HTMLDivElement, root: Root, chosen: string[], shown: boolean, chatOpen: boolean, who: string, marked: ReadonlyMap<string, BotShow>;
const opened = vi.fn(), wentTo = vi.fn(), unselected = vi.fn();
function Page() {
  const talk = useStudioTalk({ who, shown, chatOpen, tree, chosen, onTake: (id: string) => { chosen = chosen.filter((key) => tree.nodes.get(key)!.id !== id); draw(); }, list: state.bots, bots: new Map(state.bots.map((one) => [`bot:${one.id}`, { bot: one, state: "ready" as const }])), onOpen: opened, onSent: wentTo });
  marked = talk.bots;
  useEscapeLayers({ bar: talk.close, selection: unselected });
  return h("div", null, h("button", { id: "map" }), talk.element);
}
const draw = () => flushSync(() => root.render(h(Page)));
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const opener = () => $<HTMLButtonElement>("[data-studio-talk]"), bar = () => $("[data-studio-composer]"), field = () => $<HTMLTextAreaElement>("textarea")!;
const sendButton = () => $<HTMLButtonElement>("[data-studio-send]")!, goesTo = () => $("[data-studio-goes-to]")!.textContent!;
const press = (key: string, on: EventTarget = document.activeElement ?? document.body) => flushSync(() => { on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
const down = (on: Element) => flushSync(() => { on.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
const click = (on: HTMLElement | null) => flushSync(() => on!.click());
const type = (text: string) => flushSync(() => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), text);
  field().setSelectionRange(text.length, text.length);
  field().dispatchEvent(new Event("input", { bubbles: true }));
});
const choose = (...ids: string[]) => { chosen = ids.map(keyOf); draw(); };
const open = (...ids: string[]) => { choose(...ids); click(opener()); };
type Sent = Extract<Action, { type: "send" }>;
const sends = () => dispatch.mock.calls.map(([action]) => action).filter((action): action is Sent => action.type === "send");
const chips = () => [...container.querySelectorAll("[data-studio-about] bdi")].map((chip) => chip.textContent);
const lines = () => [...container.querySelectorAll<HTMLElement>("[data-studio-send-line]")].map((line) => [line.dataset.studioSendLine, line.dataset.state]);
const go = async (text: string) => { type(text); click(sendButton()); await settle(); };

let person = 0;
beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  who = `ana-${++person}`; viewer = "p_ana"; chosen = []; shown = true; chatOpen = false;
  stopLine = async () => ({ stop: false });
  for (const mock of [dispatch, opened, wentTo, unselected, asked]) mock.mockReset();
  state = { ...initialState, bots: [mine, bot("led", "Conciliador"), bot("rev", "Revisora"), bot("shop", "Oficina"), bot("aud", "Auditor", { yourAccess: "view" } as Partial<Bot>)] };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  draw();
});
afterEach(() => { root.unmount(); container.remove(); vi.unstubAllGlobals(); });

describe("opening and closing", () => {
  it("opens from its button only, with the keyboard in the field", () => {
    expect(opener()!.textContent).toBe("Talk to a bot");
    for (const key of ["/", "t", "c", "@", "Enter", " "]) press(key, document.body);
    expect(bar()).toBeNull();
    click(opener());
    expect(bar()).not.toBeNull();
    expect(document.activeElement).toBe(field());
    expect(opener()).toBeNull();
  });

  it("names what is selected on the button", () => {
    for (const [id, label] of [["bot:led", "Talk to Conciliador"], ["unit:pay", "Talk about Contas a pagar"], ["bot:aud", "Talk about Auditor"]] as const) {
      choose(id);
      expect(opener()!.textContent).toBe(label);
    }
  });

  it("closes on Escape before anything under it, keeps the draft, and gives the keyboard back", () => {
    open(); type("Falta a nota"); press("Escape");
    expect(bar()).toBeNull();
    expect(unselected).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener());
    click(opener());
    expect(field().value).toBe("Falta a nota");
  });

  it("closes on a click outside only while it is empty", () => {
    open(); down(field());
    expect(bar()).not.toBeNull();
    down($("#map")!);
    expect(bar()).toBeNull();
    click(opener()); type("Falta a nota"); down($("#map")!);
    expect(field().value).toBe("Falta a nota");
  });

  it("keeps the draft when the map goes away, and gives one person's to no other", () => {
    open(); type("Falta a nota");
    root.unmount(); root = createRoot(container); draw(); click(opener());
    expect(field().value).toBe("Falta a nota");
    who = "outra"; root.unmount(); root = createRoot(container); draw(); click(opener());
    expect(field().value).toBe("");
  });

  it("leaves Escape to the conversation while the map is under it, and keeps what was written", () => {
    open(); type("Falta a nota"); shown = false; draw(); press("Escape", document.body);
    shown = true; draw();
    expect(field().value).toBe("Falta a nota");
  });

  it("leaves Escape to a conversation open beside it, and closes from its own field", () => {
    chatOpen = true; open(); press("Escape", $("#map")!);
    expect(bar()).not.toBeNull();
    press("Escape", field());
    expect(bar()).toBeNull();
  });
});

describe("who it goes to", () => {
  it("says it before it is sent: the person's own, then the selected, then the tagged", async () => {
    open();
    expect(goesTo()).toBe("Goes to Assistente, your main bot");
    choose("bot:led");
    expect(goesTo()).toBe("Goes to Conciliador");
    type("@Revisora e @Oficina ");
    expect(goesTo()).toBe("Goes to Revisora, Oficina, each in its own chat");
    await settle();
    expect([...marked].filter(([, show]) => show.target).map(([id]) => id)).toEqual(["bot:rev", "bot:shop"]);
  });

  it("takes the name of a selected group along, unless it is taken off", async () => {
    open("unit:pay");
    expect($("[data-studio-about]")!.textContent).toContain("Contas a pagar");
    await go("O que falta?");
    expect(sends()).toMatchObject([{ botId: "mine", text: "O que falta?", studioFocus: ["unit:pay"] }]);
    open("unit:pay"); click($("[data-studio-about] button"));
    expect($("[data-studio-about]")).toBeNull();
    expect(document.activeElement).toBe(field());
    await go("E agora?");
    expect(sends()[1]).toMatchObject({ botId: "mine", text: "E agora?" });
    expect(sends()[1]!.studioFocus).toBeUndefined();
  });

  it("goes to every bot selected, and one taken off gets nothing", async () => {
    choose("bot:led", "bot:rev", "bot:shop");
    expect(opener()!.textContent).toBe("Talk to 3 bots");
    click(opener());
    expect(goesTo()).toBe("Goes to Conciliador, Revisora, Oficina, each in its own chat");
    expect(chips()).toEqual(["Conciliador", "Revisora", "Oficina"]);
    click($("[aria-label='Take Revisora off']"));
    expect(chips()).toEqual(["Conciliador", "Oficina"]);
    expect(document.activeElement).toBe(field());
    await go("Qual o estado da versão?");
    expect(sends().map(({ botId, text }) => [botId, text])).toEqual([["led", "Qual o estado da versão?"], ["shop", "Qual o estado da versão?"]]);
    expect(sends().filter(({ studioFocus }) => studioFocus)).toEqual([]);
    expect(lines().map(([id]) => id)).toEqual(["led", "shop"]);
  });

  it("goes to the tagged, over all that is selected", async () => {
    open("bot:led", "bot:rev"); await go("@Oficina bom dia");
    expect(sends().map(({ botId }) => botId)).toEqual(["shop"]);
  });

  it("with bots and other things selected goes to the bots, and shows only them", () => {
    choose("unit:pay", "bot:led", "bot:aud", "bot:rev");
    expect(opener()!.textContent).toBe("Talk to 2 bots");
    click(opener());
    expect(chips()).toEqual(["Conciliador", "Revisora"]);
  });

  it("with several things that are no bots takes all their names, each once", async () => {
    choose("unit:pay", "bot:aud", "unit:pay");
    expect(opener()!.textContent).toBe("Talk about 2 items");
    click(opener());
    expect(chips()).toEqual(["Contas a pagar", "Auditor"]);
    await go("O que falta?");
    expect(sends()).toMatchObject([{ botId: "mine", text: "O que falta?", studioFocus: ["unit:pay", "bot:aud"] }]);
  });

  it("sends a stop as it was written, without the names, so that it still stops", async () => {
    for (const answer of [async () => ({ stop: true }), async () => { throw new Error("offline"); }]) {
      stopLine = answer; open("unit:pay"); await go("stop");
      expect(sends().at(-1)).toMatchObject({ botId: "mine", text: "stop" });
    }
  });

  it("cannot be sent to nobody, and says what is missing", async () => {
    state = { ...state, bots: state.bots.slice(1) };
    open(); type("Olá");
    expect(sendButton().disabled).toBe(true);
    expect(goesTo()).toContain("Tag a bot with @");
    press("Enter"); await settle();
    expect(sends()).toEqual([]);
    expect(field().value).toBe("Olá");
  });

  it("offers bots, groups and everyone, and no bot the person does not talk to", () => {
    open(); type("@");
    const offered = $("[role=listbox]")!.textContent!;
    for (const name of ["everyone", "Contas a pagar", "Conciliador", "Oficina"]) expect(offered).toContain(name);
    expect(offered).not.toContain("Auditor");
    press("Escape");
    expect(bar(), "the list closes first").not.toBeNull();
    type("@Conc"); press("Enter");
    expect(field().value).toBe("@Conciliador ");
    expect(sends()).toEqual([]);
    type("@Auditor olá");
    expect(bar()!.textContent).toContain("No one called “Auditor” here");
  });

  it("hands @everyone to the one who passes it on, and a stop to each", async () => {
    open(); type("@everyone inventário");
    expect(goesTo()).toContain("Goes to Assistente, who passes it on");
    await go("@everyone inventário");
    expect(sends().map(({ botId, text }) => [botId, text])).toEqual([["mine", "@everyone inventário"]]);
    dispatch.mockReset(); stopLine = async () => ({ stop: true });
    click(opener()); await go("@everyone stop");
    expect(sends().map(({ botId, text }) => [botId, text])).toEqual([["mine", "stop"], ["led", "stop"], ["rev", "stop"], ["shop", "stop"]]);
  });
});

describe("after it is sent", () => {
  it("to one bot, opens its conversation, with no summary, and starts the next one empty", async () => {
    open("bot:led"); await go("Feche maio");
    expect(sends()).toMatchObject([{ botId: "led", threadId: "led-1", text: "Feche maio" }]);
    expect(wentTo.mock.calls).toEqual([["led"]]);
    expect(opened, "the conversation that got it, not the one the bot opens to").not.toHaveBeenCalled();
    expect(bar()).toBeNull();
    expect(lines()).toEqual([]);
    flushSync(() => sends()[0]!.onSent!());
    expect(marked.get("bot:led")!.sent).toBe(sends()[0]!.sendId);
    click(opener());
    expect(field().value).toBe("");
  });

  it("to one bot that did not get it, keeps the message to send again", async () => {
    open("bot:led"); await go("Feche maio");
    flushSync(() => sends()[0]!.onError!());
    expect(lines()).toEqual([["led", "failed"]]);
    click($("[data-studio-send-again]"));
    expect(sends()[1]).toMatchObject({ botId: "led", text: "Feche maio", sendId: sends()[0]!.sendId });
    expect(lines()).toEqual([["led", "sent"]]);
  });

  it("to several, opens the summary, and one that failed goes again alone", async () => {
    open(); await go("@Conciliador @Revisora @Oficina bom dia");
    expect(wentTo).not.toHaveBeenCalled();
    const [led, rev, shop] = sends();
    flushSync(() => { led!.onSent!(); rev!.onError!(); shop!.onSent!(); });
    expect(lines()).toEqual([["led", "sent"], ["rev", "failed"], ["shop", "sent"]]);
    expect($("[data-studio-send-line=rev]")!.textContent).toContain("Not sent");
    expect(container.querySelectorAll("[data-studio-send-again]")).toHaveLength(1);
    const again = $("[data-studio-send-again]")!;
    flushSync(() => { again.click(); again.click(); });
    expect(sends().map(({ botId }) => botId)).toEqual(["led", "rev", "shop", "rev"]);
    expect(sends()[3]!.sendId).toBe(rev!.sendId);
    expect(lines()[1]).toEqual(["rev", "sent"]);
  });

  it("follows each answer, opens a conversation from its line, and closes", async () => {
    open(); await go("@Conciliador @Revisora @Oficina bom dia");
    const [led, rev, shop] = sends();
    const mineTo = (sendId?: string) => ({ id: "u", role: "user", kind: "text", at: 1, text: "bom dia", sendId }) as Message;
    const says = (text: string, more = {}) => ({ id: "b", role: "bot", kind: "text", at: 2, text, turnTerminal: true, ...more }) as Message;
    const broke = { id: "e", role: "bot", kind: "activity", at: 2, tool: { name: "Turn failed", ok: false } } as Message;
    flushSync(() => { for (const one of [led, rev, shop]) one!.onSent!(); });
    state = { ...state, pendingQueued: { "shop-1": [{ queueId: "q", text: shop!.text }] },
      bots: state.bots.map((one) => one.id === "led" ? { ...one, messages: [mineTo(led!.sendId), says("Tudo **fechado**.")] } : one.id === "rev" ? { ...one, messages: [mineTo(rev!.sendId), broke] } : one) };
    draw();
    expect(lines()).toEqual([["led", "answered"], ["rev", "failed"], ["shop", "queued"]]);
    expect($("[data-studio-send-line=led]")!.textContent).toContain("Tudo fechado.");
    expect($("[data-studio-send-line=rev]")!.textContent).toContain("Stopped with an error");
    expect($("[data-studio-send-again]"), "it has the message already").toBeNull();
    click($("[data-studio-send-line=led] button"));
    expect(opened).toHaveBeenLastCalledWith("led");
    click($("[data-studio-summary-close]"));
    expect(lines()).toEqual([]);
  });

  it("keeps what failed when the map goes away, and when another message is sent", async () => {
    open(); await go("@Conciliador @Revisora bom dia");
    root.unmount();
    sends()[0]!.onSent!(); sends()[1]!.onError!();
    root = createRoot(container); draw();
    expect(lines()).toEqual([["led", "sent"], ["rev", "failed"]]);
    click(opener()); await go("@Oficina feche a loja");
    expect(lines()).toEqual([["rev", "failed"], ["shop", "sent"]]);
  });
});
