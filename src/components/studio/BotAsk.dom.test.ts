// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StudioAsk } from "../../../shared/studio-asks";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { api, ApiError } from "@/state/api";
import { useBotAsk } from "./BotAsk";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@/state/api", async (original) => ({ ...await original<object>(), api: vi.fn() }));

const preview = (line: string) => ({ mark: "", confirm: true, lines: [line], shown: [], gains: [], losses: [], hidden: false, undoable: true });
const ask = (requestId: string, more: Partial<StudioAsk> = {}): StudioAsk => ({ threadId: "t1", requestId, reason: "", nodes: ["unit:pay"], preview: preview("Release notes to Contas."), ...more });

let root: Root, host: HTMLElement, waiting: StudioAsk[], answers: (() => unknown)[], posted: unknown[], seen: ReturnType<typeof useBotAsk>["asked"];
function Held({ busy = false }: { busy?: boolean }) {
  const bot = useBotAsk({ waiting: busy, botName: (threadId) => (threadId === "t1" ? "DmzBot" : undefined) });
  seen = bot.asked;
  return bot.element;
}
const draw = async (busy = false) => { await act(async () => root.render(h(Held, { busy }))); };
const changed = async () => { await act(async () => { publishLiveFrame({ kind: "studio" } as never); await vi.advanceTimersByTimeAsync(300); }); };
const button = (name: string) => [...host.querySelectorAll("button")].find((one) => one.textContent === name);
const press = async (name: string) => { await act(async () => button(name)!.click()); };
const said = () => host.querySelector("[role=status][data-ask-said]")!.textContent;
const panel = () => host.querySelector<HTMLElement>("[data-studio-ask]");

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
  waiting = []; answers = []; posted = [];
  vi.mocked(api).mockImplementation((async (path: string, init?: { body?: string }) => {
    if (path === "/api/studio/asks") return { asks: waiting };
    posted.push([path, JSON.parse(init!.body!)]);
    return answers.shift()!();
  }) as never);
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

it("shows the request of the bot with what it changes, and answers it by the card of the conversation", async () => {
  waiting = [ask("a")];
  await draw();
  expect(panel()!.textContent).toContain("DmzBot asks");
  expect(panel()!.textContent).toContain("Release notes to Contas.");
  expect(seen).toEqual({ nodes: new Set(["unit:pay"]), waiting: false });
  expect(document.activeElement).toBe(document.body);
  answers = [() => { waiting = []; return { ok: true, outcome: "allowed-once", result: { state: "applied" } }; }];
  await press("Yes, do it");
  expect(posted).toEqual([["/api/threads/t1/respond", { requestId: "a", behavior: "allow" }]]);
  await changed();
  expect([panel(), said(), seen]).toEqual([null, "Done.", null]);
});

it("says no by the same card", async () => {
  waiting = [ask("a")];
  await draw();
  answers = [() => { waiting = []; return { ok: true, outcome: "rejected", result: { state: "denied" } }; }];
  await press("No");
  expect(posted).toEqual([["/api/threads/t1/respond", { requestId: "a", behavior: "deny" }]]);
  await changed();
  expect([panel(), said()]).toEqual([null, "Request refused."]);
});

it("keeps the request and says why when this person's answer is refused there, and never says done", async () => {
  waiting = [ask("a")];
  await draw();
  answers = [() => { throw new ApiError("Someone else has to answer this.", 403); }];
  await press("Yes, do it");
  await changed();
  expect(panel()!.textContent).toContain("Someone else has to answer this.");
  expect(said()).not.toContain("Done");
});

it("shows the new preview and asks for the yes again when what it would change moved on", async () => {
  waiting = [ask("a")];
  await draw();
  answers = [() => { waiting = [ask("b", { preview: preview("Release notes to Vendas.") })]; throw new ApiError("The structure changed.", 409); }];
  await press("Yes, do it");
  await changed();
  expect(posted).toHaveLength(1);
  expect(panel()!.textContent).toContain("Release notes to Vendas.");
  expect(panel()!.querySelector("[role=alert]")!.textContent).toContain("This is the new preview");
  expect(button("Yes, do it")!.disabled).toBe(false);
});

it("says a failed change changed nothing", async () => {
  waiting = [ask("a")];
  await draw();
  answers = [() => { waiting = []; return { ok: true, outcome: "rejected", result: { state: "failed", error: "The group is gone." } }; }];
  await press("Yes, do it");
  await changed();
  expect(panel()!.textContent).toContain("The group is gone.");
  expect(said()).not.toContain("Done");
});

it("says so when the answer came by the conversation", async () => {
  waiting = [ask("a")];
  await draw();
  waiting = [];
  await changed();
  expect(panel()!.textContent).toContain("Already answered in the conversation.");
  expect(button("Yes, do it")).toBeUndefined();
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(panel()).toBeNull();
});

it("offers to try again where the preview could not be read, with no yes to nothing", async () => {
  waiting = [ask("a", { preview: null, nodes: [] })];
  await draw();
  expect(panel()!.textContent).toContain("The preview didn't load. Nothing was changed.");
  expect(button("Yes, do it")!.disabled).toBe(true);
  expect(button("No")!.disabled).toBe(false);
  waiting = [ask("a")];
  await press("Try again");
  expect(panel()!.textContent).toContain("Release notes to Contas.");
});

it("waits behind a question the person has open, with a sign on the node", async () => {
  waiting = [ask("a")];
  await draw(true);
  expect(panel()).toBeNull();
  expect(seen).toEqual({ nodes: new Set(["unit:pay"]), waiting: true });
  expect(said()).toContain("DmzBot");
  await draw(false);
  expect(panel()).not.toBeNull();
});

it("shows a request with no node, as of an internal address, and one whose bot it can't name", async () => {
  waiting = [ask("a", { threadId: "room", nodes: [], preview: preview("Release 10.0.0.1 to servers.") })];
  await draw();
  expect(panel()!.textContent).toContain("A bot asks");
  expect(panel()!.textContent).toContain("Release 10.0.0.1 to servers.");
  expect(seen).toBeNull();
});

it("goes under the notice of the map when the two do not fit side by side, and back once it closes", async () => {
  waiting = [ask("a")];
  await draw();
  const card = panel()!, notice = document.createElement("div");
  card.style.position = "absolute";
  const lay = (element: HTMLElement, box: Record<string, number>) => { for (const [key, value] of Object.entries(box)) Object.defineProperty(element, key, { configurable: true, get: () => value }); };
  notice.setAttribute("data-studio-notice", "");
  lay(card, { offsetLeft: 624, offsetWidth: 360 });
  lay(notice, { offsetLeft: 290, offsetWidth: 420, offsetTop: 12, offsetHeight: 54 });
  await act(async () => { host.appendChild(notice); });
  expect(card.style.top).toBe("74px");
  expect(card.style.maxHeight).toBe("calc(100% - 90px)");
  await act(async () => { notice.remove(); });
  expect([card.style.top, card.style.maxHeight]).toEqual(["", ""]);
  // Room for both: the card keeps its corner.
  lay(card, { offsetLeft: 1064 });
  await act(async () => { host.appendChild(notice); });
  expect(card.style.top).toBe("");
});
