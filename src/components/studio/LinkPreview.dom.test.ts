// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { StudioPreview } from "../../../shared/studio";
import type { LinkOperation } from "@/lib/studio/link-drag";
import { configTarget } from "@/lib/studio/config/targets";
import { LinkPreview } from "./LinkPreview";

const dispatch = vi.fn();
vi.mock("@/state/store-select", () => ({
  useStoreDispatch: () => dispatch,
  useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [{ id: "other", name: "Billing" }, { id: "mine", name: "Dex", defaultBot: { person: "me@x.test" } }] }),
}));
vi.mock("@/lib/default-bot", async (original) => ({ ...await original<typeof import("@/lib/default-bot")>(), useViewerEmail: () => "me@x.test" }));

// The connections as the server answers them: who may not configure the bot is refused, and `can` says who turns one on.
const connections = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock("@/lib/studio/use-bot-connections", () => ({ useBotConnections: () => ({ answer: connections.answer, reload: () => {} }) }));
const teamwork = (can: boolean) => ({ items: [{ id: "teamwork", on: false, can, origin: "manual" }], requests: [] });

const between: LinkOperation = { op: "create_agent_link", from: { kind: "person", id: "me" }, to: { kind: "person", id: "lia" }, administration: true };
const preview = { mark: "m1", confirm: true, lines: ["Ana will be able to send Lia notices."], shown: [], gains: [], losses: [], hidden: false, undoable: true };
let host: HTMLDivElement, root: Root;
const apply = vi.fn(), cancel = vi.fn(), terms = vi.fn();
const render = (operation: LinkOperation, mayAsk?: boolean, shown: StudioPreview = preview) => flushSync(() => root.render(createElement(LinkPreview,
  { from: "Ana", to: "Lia", operation, mayAsk, preview: shown, error: undefined, sending: false, onTerms: terms, onApply: apply, onCancel: cancel })));
const labels = () => [...host.querySelectorAll("label")].map((one) => one.textContent);
const button = (text: string) => [...host.querySelectorAll("button")].find((one) => one.textContent === text);
const press = (text: string) => flushSync(() => button(text)!.click());

beforeEach(() => {
  setLocale("en");
  dispatch.mockClear(); apply.mockClear(); cancel.mockClear();
  connections.answer = teamwork(true);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("a link between two people's own agents, asked for on the map", () => {
  it("offers to notify and to ask, never work, with notices alone to begin with", () => {
    render(between);
    expect(labels()).not.toContain("give work");
    const box = (text: string) => [...host.querySelectorAll("label")].find((one) => one.textContent === text)!.querySelector("input")!;
    expect([box("notify").checked, box("ask").checked]).toEqual([true, false]);
    expect(host.textContent).not.toContain("How to link");
  });

  it("says that who asks cannot send yet, and leads to where their bot is connected", () => {
    render(between, false, { ...preview, warnings: [{ code: "no-teamwork", group: "", bot: "other" }] });
    expect(host.textContent).toContain("Ana doesn't have the “Work between bots” connection, so it won't be able to send.");
    press("Connect");
    // It lands on the card's connections, where the switch is, not at the top of the card.
    const opened = dispatch.mock.calls.map(([action]) => action).find((action) => action.type === "configure");
    expect(opened.botId).toBe("other");
    expect(configTarget(opened.section, { page: opened.page })).toEqual({ open: "card", row: "connections" });
    expect([cancel.mock.calls.length, apply.mock.calls.length]).toEqual([1, 0]);
    // A bot that is not on this person's list has no card to open: it is only said.
    render(between, false, { ...preview, warnings: [{ code: "no-teamwork", group: "", bot: "theirs" }] });
    expect([host.textContent!.includes("won't be able to send"), button("Connect")]).toEqual([true, undefined]);
  });

  it("offers the way only to who may turn the connection on for that bot", () => {
    for (const answer of [teamwork(false), "failed", null]) {
      connections.answer = answer;
      render(between, false, { ...preview, warnings: [{ code: "no-teamwork", group: "", bot: "other" }] });
      expect([host.textContent!.includes("won't be able to send"), button("Connect")]).toEqual([true, undefined]);
    }
  });

  it("from one's own node, asks by conversation unless the administration's is chosen", () => {
    render(between, true);
    expect(host.textContent).toContain("Ask through Dex, in chat. Lia decides whether to accept.");
    expect([labels(), button("Link"), host.textContent!.includes("notices")]).toEqual([[], undefined, false]);
    press("Open the chat");
    expect(dispatch).toHaveBeenCalledWith({ type: "select", id: "mine" });
    expect([cancel.mock.calls.length, apply.mock.calls.length]).toEqual([1, 0]);

    press("Link as administration");
    expect(host.textContent).toContain("Ana will be able to send Lia notices.");
    press("Link");
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
