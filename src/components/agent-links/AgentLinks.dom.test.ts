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

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api }));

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
/** As a person types: React reads the value through the input's own setter. */
const type = (input: HTMLInputElement, value: string) => flushSync(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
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

  it("says what the link may write, to whom, and that one's own agent changes it, with nothing to press", () => {
    const text = show([link({ conversation: undefined, writes: { actions: ["draft", "send"], recipients: ["rui@acme.test", "eva@acme.test"] } })]);
    expect(text).toContain("May write: create Gmail drafts, send email");
    expect(text).toContain("Only to rui@acme.test, eva@acme.test");
    expect(text).toContain("To change this, ask your agent");
    expect(host.querySelector("button")).toBeNull();
    const calendar = show([link({ writes: { actions: ["event"], recipients: [] } })]);
    expect(calendar).toContain("May write: create calendar events");
    expect(calendar).not.toContain("Only to");
    expect(show([link()])).not.toContain("May write");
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

  it("keeps the keyboard on the button when pausing turns it into resuming", () => {
    show([link({ actions: ["pause", "end"] })]);
    const named = (text: string) => [...host.querySelectorAll("button")].find((button) => button.textContent === text)!;
    named("Pause").focus();
    show([link({ actions: ["resume", "end"], standing: { status: "paused", reason: "paused" } })]);
    expect(document.activeElement).toBe(named("Resume"));
  });

  it("names a group as a group, shows it on a member's own agent, and says why an archived one stopped", () => {
    const group = link({ id: "g1", from: { kind: "group", name: "Sales", mine: false, member: true, scope: "people" }, to: { kind: "bot", name: "Invoices", botId: "billing", mine: false }, conversation: undefined, refusals: undefined, lastUsedAt: undefined });
    expect(show([group])).toContain("People of Sales → Invoices");
    expect(show([{ ...group, standing: { status: "paused", reason: "no-group" } }])).toContain("Paused: the group was archived");
    expect(linksOfBot([group], { id: "mine-bot" }, true).map((one) => one.id)).toEqual(["g1"]);
    expect(linksOfBot([{ ...group, from: { kind: "group", name: "Sales", mine: false, scope: "people" } }], { id: "mine-bot" }, true)).toEqual([]);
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

  const between = (over: Partial<LinkView> = {}) => link({
    id: "g2", conversation: undefined, refusals: undefined, lastUsedAt: undefined, reads: [],
    from: { kind: "group", name: "Buying", mine: true, groupId: "b", scope: "bots-coordinator" },
    to: { kind: "group", name: "Stocking", mine: false, groupId: "s", scope: "bots-all" }, ...over,
  });
  const named = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === name)!;

  it("says which of a group's bots enter, and what its responsibles read and when it works", () => {
    const text = show([between()]);
    expect(text).toContain("Coordinator of Buying → All bots of Stocking");
    expect(text).toContain("The people responsible for both groups read what the bots sent each other, never the conversation behind it.");
    expect(text).toContain("It works only while someone is talking with the asking bot.");
    expect(show([link()])).not.toContain("never the conversation behind it");
  });

  it("accepts and approves where the server offers it", () => {
    show([between({ actions: ["accept", "approve"] })]);
    flushSync(() => named("Accept").click());
    expect(act).toHaveBeenLastCalledWith("g2", "accept");
    flushSync(() => named("Approve").click());
    expect(act).toHaveBeenLastCalledWith("g2", "approve");
  });

  it("changes the limits in a dialog, sending only what was filled in", () => {
    show([between({ actions: ["limit"], can: ["ask", "work"] })]);
    flushSync(() => named("Change limits").click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const [rounds] = [...dialog.querySelectorAll<HTMLInputElement>('input:not([type="checkbox"])')];
    type(rounds!, "2");
    flushSync(() => dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1]!.click());
    flushSync(() => named("Save").click());
    expect(act).toHaveBeenLastCalledWith("g2", "limit", { can: ["ask"], rounds: 2 });
  });

  it("offers what was asked and answered only where the server says the viewer reads it", () => {
    show([between()]);
    expect(named("Requests and answers")).toBeUndefined();
    show([between({ exchange: true })]);
    expect(named("Requests and answers")).toBeDefined();
  });

  // Several buttons beside the text squeeze who asks whom into a column a word wide.
  it("puts a row's buttons under its text once there are more than two", () => {
    show([between({ exchange: true, actions: ["limit", "pause", "end"] })]);
    expect(host.querySelector("li")!.className).not.toContain("sm:flex-row");
    show([between({ actions: ["pause", "end"] })]);
    expect(host.querySelector("li")!.className).toContain("sm:flex-row");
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


describe("each request over a link", () => {
  const named = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === name);

  it("says on the row how many are under way and since when", () => {
    const since = new Date().setHours(14, 3, 0, 0);
    expect(show([link({ running: { count: 1, since } })])).toContain("1 request in progress since 2:03 PM");
    expect(show([link({ running: { count: 2, since } })])).toContain("2 requests in progress since 2:03 PM");
  });

  it("opens them one by one for who the server says may, with what was done and no text", async () => {
    api.mockResolvedValue({ requests: [
      { at: Date.UTC(2026, 11, 25, 12), from: "Ana", state: "answered", sent: 1, drafted: 2, events: 1, refused: 3 },
      { at: Date.UTC(2026, 11, 25, 13), from: "Bia", state: "running" },
      { at: Date.UTC(2026, 11, 25, 14), from: "Ana", state: "unanswered" },
    ] });
    show([link()]);
    expect(named("History")).toBeUndefined();
    show([link({ history: true })]);
    flushSync(() => named("History")!.click());
    await vi.waitFor(() => expect(document.body.textContent).toContain("Bia"));
    expect(api).toHaveBeenCalledWith("/api/agent-links/l1/requests");
    for (const words of ["Answered", "In progress", "No answer", "1 email sent", "2 drafts created", "1 calendar event created", "3 actions refused", "never what was said"]) expect(document.body.textContent).toContain(words);
  });

  it("says when there is none yet, and offers to try again when they can't be read", async () => {
    api.mockRejectedValueOnce(new Error("no")).mockResolvedValue({ requests: [] });
    show([link({ history: true })]);
    flushSync(() => named("History")!.click());
    await vi.waitFor(() => expect(named("Try again")).toBeDefined());
    flushSync(() => named("Try again")!.click());
    await vi.waitFor(() => expect(document.body.textContent).toContain("No request has come over this link yet."));
  });
});

describe("the files a shared bot's link releases", () => {
  it("names them to who manages it, and takes one away", () => {
    show([link({ to: { kind: "bot", name: "Billing", botId: "billing", mine: true }, files: ["terms.txt", "prices.txt"], actions: ["pause", "end"] })]);
    const open = [...host.querySelectorAll("button")].find((button) => button.textContent === "Files")!;
    flushSync(() => open.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("terms.txt");
    flushSync(() => dialog.querySelector<HTMLButtonElement>('button[aria-label="Stop releasing prices.txt"]')!.click());
    expect(act).toHaveBeenCalledWith("l1", "limit", { dropFile: { at: 1, name: "prices.txt" } });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

// Of one of the administration (ADR 0038): giving back or giving more is said before it is done.
describe("a link of the administration on the list", () => {
  const made = (over: Partial<LinkView> = {}) => link({
    administration: true, side: "network", from: { kind: "person", name: "Ana", mine: false }, to: { kind: "person", name: "Lia", mine: false },
    can: ["notify"], rounds: 4, expiresAt: null, conversation: undefined, refusals: undefined, lastUsedAt: undefined, reads: [],
    actions: ["limit", "pause", "end"], ...over,
  });
  const button = (text: string) => [...document.querySelectorAll("button")].find((one) => one.textContent === text);
  const press = (text: string) => flushSync(() => button(text)!.click());
  const said = () => document.querySelector("[role=alertdialog]")?.textContent ?? "";
  const boxes = () => [...document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
  const fields = () => [...document.querySelectorAll<HTMLInputElement>("input:not([type=checkbox])")];

  it("is marked as the administration's", () => {
    expect(show([made()])).toContain("From the administration");
    expect(show([link()])).not.toContain("From the administration");
  });

  it("is taken over after saying what comes back", () => {
    show([made({ actions: ["accept", "limit", "pause", "end"], standing: { status: "paused", reason: "grantor" } })]);
    expect(button("Accept")).toBeUndefined();
    press("Take over");
    expect(act).not.toHaveBeenCalled();
    expect(said()).toContain("Take over this link?");
    expect(said()).toContain("You start answering for it, and Ana can again send Lia: notify. What passes is still read on Lia's side; you see only the terms.");
    flushSync(() => [...document.querySelectorAll("[role=alertdialog] button")].find((one) => one.textContent === "Take over")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(act).toHaveBeenCalledWith("l1", "accept");
  });

  it.each([[{ name: "Sam" }, "Sam starts reading what passes"], [{}, "Who is responsible for Lia starts reading what passes"]])("is taken over saying who starts reading it (%o)", (nextReader, says) => {
    show([made({ actions: ["accept", "limit", "pause", "end"], nextReader, standing: { status: "paused", reason: "grantor" } })]);
    press("Take over");
    expect(said()).toContain(`You start answering for it, and Ana can again send Lia: notify. ${says}; you see only the terms.`);
    expect(said()).not.toContain("still read");
  });

  // Taking over does not lift a pause somebody put by hand: the row then offers "resume" too.
  it.each([
    [undefined, "What passes is still read on Lia's side; you see only the terms."],
    [{ name: "Sam" }, "Sam starts reading what passes; you see only the terms."],
  ])("is taken over while paused by hand, saying it stays paused (%o)", (nextReader, reads) => {
    show([made({ actions: ["accept", "limit", "resume", "end"], nextReader, standing: { status: "paused", reason: "grantor" } })]);
    press("Take over");
    expect(said()).toContain(`You become responsible for it. It stays paused until you resume it. ${reads}`);
    expect(said()).not.toContain("can again send");
  });

  // Lifting the pause of one nobody answers for frees nothing by itself: somebody has to take it over first.
  it.each([
    [["accept", "limit", "resume", "end"] as const, false, "The pause is lifted, but Ana can send to Lia again only once someone takes over this link."],
    [["limit", "resume", "end"] as const, true, "The pause is lifted, but Ana can send to Lia again only once the group has someone responsible to take over this link."],
    [["limit", "resume", "end"] as const, false, "Ana can again send Lia: notify."],
  ])("says before resuming what resuming gives (%o, %o)", (actions, noReader, says) => {
    show([made({ actions: [...actions], ...(noReader ? { noReader: true as const } : {}), standing: { status: "paused", reason: "grantor" } })]);
    press("Resume");
    expect(said()).toContain(says);
    expect(said().includes("can again send")).toBe(says.startsWith("Ana can again"));
  });

  it("says of one nobody can read why it stopped and what frees it", () => {
    const to = { kind: "group" as const, name: "Sales", mine: false, scope: "bots-coordinator" as const };
    const text = show([made({ to, noReader: true, standing: { status: "paused", reason: "grantor" } })]);
    const why = "Nobody is responsible for Sales. Give the group someone responsible to take it over.";
    // On a line of its own, under the terms; the chip alone names the state.
    expect([...host.querySelectorAll("[data-data-list-note]")].map((note) => note.textContent)).toEqual([why]);
    expect(text).not.toContain("Stopped");
    expect(show([made({ to, standing: { status: "paused", reason: "grantor" } })])).not.toContain("Nobody is responsible");
  });

  it("is resumed after saying what it may again", () => {
    show([made({ actions: ["limit", "resume", "end"], standing: { status: "paused", reason: "paused" } })]);
    press("Resume");
    expect(act).not.toHaveBeenCalled();
    expect(said()).toContain("Ana can again send Lia: notify.");
    flushSync(() => [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].find((one) => one.textContent === "Resume")!.click());
    expect(act).toHaveBeenCalledWith("l1", "resume");
  });

  it("is widened after saying what changed, and narrowed at once", () => {
    show([made()]);
    press("Change limits");
    flushSync(() => boxes()[0]!.click());
    type(fields()[0]!, "9");
    type(fields()[1]!, "1");
    press("Save");
    expect(said()).toContain("Widen this link?");
    expect(said()).toContain("Ana can now send Lia: ask, notify. Rounds per request: 9.");
    // A term where there was none narrows: it is not said among what is gained.
    expect(said()).not.toContain("Ends in");
    expect(act).not.toHaveBeenCalled();
    flushSync(() => [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].find((one) => one.textContent === "Widen")!.click());
    expect(act).toHaveBeenCalledWith("l1", "limit", { can: ["ask", "notify"], rounds: 9, days: 1 });

    act.mockClear();
    press("Change limits");
    type(fields()[0]!, "2");
    press("Save");
    expect(said()).toBe("");
    expect(act).toHaveBeenCalledWith("l1", "limit", { rounds: 2 });
  });

  it("says a term that grew, in the singular for one day", () => {
    show([made({ expiresAt: Date.now() + 3_600_000 })]);
    press("Change limits");
    type(fields()[1]!, "1");
    press("Save");
    expect(said()).toContain("Ana can now send Lia: notify. Ends in 1 day.");
  });
});
