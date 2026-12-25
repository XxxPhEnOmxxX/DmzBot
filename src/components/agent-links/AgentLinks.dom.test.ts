// @vitest-environment happy-dom
// The links between agents on the web (2026-12-13-14, L5a): what each row says, and that reading is all it does.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LinkView } from "../../../shared/agent-link-view";
import { setLocale } from "@/lib/i18n";
import { linksOfBot } from "@/lib/agent-links";
import { AgentLinksList, OutsideEntries } from "./AgentLinksList";

const link = (over: Partial<LinkView> = {}): LinkView => ({
  id: "l1", from: { kind: "person", name: "Ana", mine: false }, to: { kind: "person", name: "Bruno", mine: true },
  side: "mine", can: ["ask", "work"], reads: ["googlecalendar", "gmail"], rounds: 4, expiresAt: Date.UTC(2027, 0, 5, 12),
  standing: { status: "active" }, lastUsedAt: Date.now() - 2 * 86_400_000,
  refusals: { count: 1, lastAt: Date.now() - 86_400_000, tool: "Bash" }, conversation: { botId: "b", threadId: "t" },
  ...over,
});

let host: HTMLDivElement;
let root: Root;
const open = vi.fn();
const act = vi.fn();
const show = (links: LinkView[]) => { flushSync(() => root.render(createElement(AgentLinksList, { links, onOpen: open, onAct: act }))); return host.textContent ?? ""; };

beforeEach(() => { setLocale("en"); open.mockClear(); act.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("the list of links", () => {
  it("says who asks whom, what the link lets, how it stands and what happened", () => {
    const text = show([link()]);
    expect(text).toContain("Ana → You");
    expect(text).toContain("Active");
    expect(text).toContain("May ask, give work");
    expect(text).toContain("Reads: Google Calendar, Gmail");
    expect(text).toContain("4 rounds per request");
    expect(text).toContain("Until Jan 5");
    expect(text).toContain("Last used 2 days ago");
    expect(text).toContain("1 refusal, last yesterday");
    expect(text).toContain("Refused: Bash");
  });

  it("opens the conversation that answers only where one is given, and offers no other action", () => {
    show([link()]);
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Open conversation"]);
    buttons[0]!.click();
    expect(open).toHaveBeenCalledWith({ botId: "b", threadId: "t" });
    show([link({ conversation: undefined })]);
    expect(host.querySelector("button")).toBeNull();
  });

  it("names a group as a group, shows it on a member's own agent, and says why an archived one stopped", () => {
    const group = link({ id: "g1", from: { kind: "group", name: "Sales", mine: false, member: true }, to: { kind: "bot", name: "Invoices", botId: "billing", mine: false }, conversation: undefined, refusals: undefined, lastUsedAt: undefined });
    expect(show([group])).toContain("Group Sales → Invoices");
    expect(show([{ ...group, standing: { status: "paused", reason: "no-group" } }])).toContain("Paused: the group was archived");
    expect(linksOfBot([group], { id: "mine-bot" }, true).map((one) => one.id)).toEqual(["g1"]);
    expect(linksOfBot([{ ...group, from: { kind: "group", name: "Sales", mine: false } }], { id: "mine-bot" }, true)).toEqual([]);
  });

  it.each([
    [{ status: "pending", reason: "awaiting-grant" }, "Waiting to be accepted"],
    [{ status: "pending", reason: "awaiting-admin" }, "Waiting for an admin"],
    [{ status: "paused", reason: "paused" }, "Paused"],
    [{ status: "paused", reason: "policy" }, "Paused: not allowed here"],
    [{ status: "paused", reason: "grantor" }, "Paused: access was lost"],
    [{ status: "paused", reason: "no-coordinator" }, "Paused: the group has no coordinator"],
    [{ status: "expired" }, "Expired"],
  ] as const)("says %j in words", (standing, words) => {
    expect(show([link({ standing })])).toContain(words);
  });

  it("keeps the person's own links apart from the rest of the network, and says where links come from when there are none", () => {
    const text = show([link(), link({ id: "l2", side: "network", from: { kind: "person", name: "Sam", mine: false }, to: { kind: "bot", name: "Billing", botId: "x", mine: false }, conversation: undefined, refusals: undefined, lastUsedAt: undefined })]);
    expect(text.indexOf("Your links")).toBeLessThan(text.indexOf("Rest of the network"));
    expect(text).toContain("Sam → Billing");
    expect(show([])).toContain("Ask your agent to link with someone.");
  });

  it("gives each bot's panel its links: the person's own on their agent, the bot's own on a shared one", () => {
    const links = [link(), link({ id: "l2", to: { kind: "bot", name: "Billing", botId: "billing", mine: true } }), link({ id: "l3", side: "network", to: { kind: "person", name: "Carla", mine: false } })];
    expect(linksOfBot(links, { id: "mine-bot" }, true).map((one) => one.id)).toEqual(["l1"]);
    expect(linksOfBot(links, { id: "billing" }, false).map((one) => one.id)).toEqual(["l2"]);
    expect(linksOfBot(links, { id: "other" }, false)).toEqual([]);
  });

  it("offers on a row only what the server said this person may do, and asks before undoing", () => {
    show([link({ conversation: undefined, actions: ["pause", "end"] })]);
    const named = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === name)!;
    expect([...host.querySelectorAll("button")].map((one) => one.textContent)).toEqual(["Pause", "Undo"]);
    flushSync(() => named("Pause").click());
    expect(act).toHaveBeenLastCalledWith("l1", "pause");
    flushSync(() => named("Undo").click());
    expect(act).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("This cannot be undone");
    // Above the map's dialog, which sits at z-[60]: behind it the confirmation could not be answered.
    expect(named("Undo link").closest(".fixed")?.className).toContain("z-[70]");
    flushSync(() => named("Undo link").click());
    expect(act).toHaveBeenLastCalledWith("l1", "end");
    show([link({ conversation: undefined, actions: ["resume", "end"] })]);
    flushSync(() => named("Resume").click());
    expect(act).toHaveBeenLastCalledWith("l1", "resume");
  });
});

describe("the entries from outside", () => {
  const show = (entries: Parameters<typeof OutsideEntries>[0]["entries"]) => { flushSync(() => root.render(createElement(OutsideEntries, { entries }))); return host.textContent ?? ""; };

  it("says what enters by which bot, who answers and what is stopped, that it is no link, and offers nothing to press", () => {
    const text = show([
      { kind: "api", botId: "b", bot: "Billing" },
      { kind: "agent", botId: "b", bot: "Billing", name: "Help desk", responsible: "Sam", stopped: true },
      { kind: "agent", botId: "s", bot: "Stock", name: "Scanner", responsible: null },
    ]);
    expect(text).toContain("Bot API → Billing");
    expect(text).toContain("Help desk → Billing");
    expect(text).toContain("Responsible: Sam");
    expect(text).toContain("No one responsible");
    expect(text).toContain("Stopped");
    expect(text).not.toContain("reach");
    expect(text).toContain("An entry from outside is not a link");
    expect(text).toContain("does not connect installations");
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });

  it("shows nothing when there are none", () => {
    expect(show([])).toBe("");
  });
});

