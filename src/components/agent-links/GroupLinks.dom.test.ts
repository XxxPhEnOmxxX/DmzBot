// @vitest-environment happy-dom
// The links of a group, on its page (2026-12-13-14, L10b): its own links, a new one to another group, and what was
// asked and answered for who reads it.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LinkView } from "../../../shared/agent-link-view";
import { setLocale } from "@/lib/i18n";
import { GroupLinks } from "./GroupLinks";

const api = vi.fn();
vi.mock("@/state/api", () => ({ api: (...args: unknown[]) => api(...args) }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => ({ status: "server" }) }));
vi.mock("@/lib/org-events", () => ({ useOrgChanges: () => {} }));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => () => {} }));

const between: LinkView = {
  id: "g1", side: "mine", can: ["ask"], reads: [], rounds: 4, expiresAt: null, standing: { status: "active" }, exchange: true,
  from: { kind: "group", name: "Buying", mine: true, groupId: "b", scope: "bots-coordinator" },
  to: { kind: "group", name: "Stocking", mine: false, groupId: "s", scope: "bots-coordinator" },
};
const elsewhere: LinkView = { ...between, id: "g2", from: { ...between.from, name: "Sales", groupId: "x" }, to: { ...between.to, name: "Finance", groupId: "y" } };

let host: HTMLDivElement;
let root: Root;
const named = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === name)!;
const units = [{ id: "b", name: "Buying" }, { id: "s", name: "Stocking" }];

beforeEach(async () => {
  setLocale("en");
  api.mockReset();
  api.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (path.endsWith("/exchange")) return { entries: [{ at: 1, request: "@Keeper how many?", answer: "Seven." }, { at: 2, request: "@Keeper and now?" }] };
    return init?.method ? { ok: true } : { links: [between, elsewhere], outside: [{ kind: "api", botId: "billing", bot: "Billing" }] };
  });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  flushSync(() => root.render(createElement(GroupLinks, { unitId: "b", units })));
  await vi.waitFor(() => expect(host.textContent).toContain("Coordinator of Buying"));
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("a group's links", () => {
  it("lists the links with this group at either end, and no other", () => {
    expect(host.textContent).toContain("Coordinator of Buying → Coordinator of Stocking");
    expect(host.textContent).not.toContain("Finance");
  });

  it("shows nothing of what enters from outside, which belongs to no group", () => {
    expect(host.textContent).not.toContain("Entries from outside");
  });

  it("asks for a link from this group to the one chosen, coordinators only unless told otherwise", async () => {
    const select = host.querySelector("select")!;
    expect([...select.options].map((option) => option.textContent)).toEqual(["Choose a group", "Stocking"]);
    flushSync(() => { select.value = "s"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    named("Ask for this link").focus();
    flushSync(() => named("Ask for this link").click());
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/api/agent-links", { method: "POST", body: JSON.stringify({ fromGroup: "b", toGroup: "s", allBots: false }) }));
    await vi.waitFor(() => expect(document.activeElement).toBe(host.querySelector("[aria-haspopup=listbox]")));
  });

  it("shows each request with its answer, and says when there is none yet", async () => {
    flushSync(() => named("Requests and answers").click());
    await vi.waitFor(() => expect(document.body.textContent).toContain("Seven."));
    expect(document.body.textContent).toContain("@Keeper how many?");
    expect(document.body.textContent).toContain("No answer reached who asked");
    expect(api).toHaveBeenCalledWith("/api/agent-links/g1/exchange");
  });
});
