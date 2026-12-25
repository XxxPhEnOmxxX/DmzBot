// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicLinkState, PublicLinkView } from "../../../shared/published-page";
import { ApiError } from "@/state/api";

const PAGE = "abcdefghijklmnopqrstuvwxyz", PATH = "/p/AAAAAAAAAAAAAAAAAAAAAA/";
const fixture = vi.hoisted(() => ({ publish: true as boolean | null }));
const api = vi.hoisted(() => vi.fn(async (_path: string, _init?: RequestInit): Promise<unknown> => ({})));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
vi.mock("@/lib/use-permission", () => ({ useCan: () => fixture.publish }));
const openExternalLink = vi.hoisted(() => vi.fn(async (_url: string) => {}));
vi.mock("@/lib/app-links", () => ({ openExternalLink }));
const writeText = vi.fn(async (_text: string) => {});

import { approvalCardOutcome, titledCard, titledCardAction } from "../ApprovalCard";
import { PublicLinkControls } from "./PublicLinkControls";

const DAY = 24 * 60 * 60_000;
const validity = { days: [7, 30, 90], defaultDays: 30, maxDays: null };
const link = (state: PublicLinkState, over: Partial<PublicLinkView> = {}): PublicLinkView => ({
  pageId: PAGE, botId: "pepper", person: "ana", title: "Bake sale", state,
  ...(state === "pending" ? { pending: { requestId: "req1", days: 30, live: false, files: ["index.html", "data.csv"] } }
    : { path: PATH, expiresAt: Date.now() + 20 * DAY, live: false, approvedBy: "ana", visits: 3 }),
  ...over,
});
/** What GET answers; `null` is a page that is not this person's. */
let status: { enabled: boolean; validity: typeof validity; link: PublicLinkView | null } | null;
const serve = async (_path: string, init?: RequestInit) => {
  if (!init?.method) {
    if (!status) throw new ApiError("Not found.", 404, {});
    return structuredClone(status);
  }
  return { ok: true, requestId: "req2" };
};

let container: HTMLDivElement, root: Root;
const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
async function render() {
  await act(async () => root.render(createElement(PublicLinkControls, { pageId: PAGE })));
  await settle();
}
const dialog = () => document.querySelector<HTMLElement>("[role=dialog], [role=alertdialog]");
const buttons = (within: ParentNode = document.body) => [...within.querySelectorAll("button")];
const named = (name: string, within: ParentNode = document.body) => buttons(within).find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);
const press = async (name: string, within?: ParentNode) => {
  const found = named(name, within);
  expect(found, name).toBeDefined();
  await act(async () => { found!.click(); });
  await settle();
};
const writes = () => api.mock.calls.filter(([, init]) => init?.method).map(([path, init]) => [init!.method, path.replace(`/api/public-links/${PAGE}`, ""), init!.body ? JSON.parse(String(init!.body)) : undefined]);

beforeEach(() => {
  fixture.publish = true;
  status = { enabled: true, validity, link: null };
  api.mockReset().mockImplementation(serve);
  openExternalLink.mockClear();
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("a page's public link, for its person", () => {
  it("draws nothing for anyone who is not the page's person", async () => {
    status = null;
    await render();
    expect(container.textContent).toBe("");
  });

  it("offers nothing while public links are off and the page has none", async () => {
    status = { enabled: false, validity, link: null };
    await render();
    expect(container.textContent).toBe("");
  });

  it("offers nothing new to a person who may not publish", async () => {
    fixture.publish = false;
    await render();
    expect(container.textContent).toBe("");
  });

  it("asking publishes nothing: the files are listed, Confirm is not focused and following changes is unchecked", async () => {
    await render();
    api.mockImplementation(async (path, init) => {
      if (init?.method === "POST") status = { enabled: true, validity, link: link("pending") };
      return serve(path, init);
    });
    await press("Create public link");
    expect(writes()).toEqual([["POST", "", {}]]);
    expect(dialog()!.textContent).toContain("Anyone who has the link can see this page");
    expect([...dialog()!.querySelectorAll("li")].map((each) => each.textContent)).toEqual(["index.html", "data.csv"]);
    expect(document.activeElement?.textContent).toBe("Cancel");
    expect(dialog()!.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked).toBe(false);
    expect(dialog()!.querySelector("select")!.value).toBe("30");
  });

  it("goes public only on the person's Confirm, with the request that was shown", async () => {
    status = { enabled: true, validity, link: link("pending") };
    await render();
    await press("Review and confirm");
    expect(writes()).toEqual([]);
    await press("Confirm", dialog()!);
    expect(writes()).toEqual([["POST", "/confirm", { requestId: "req1" }]]);
    expect(dialog()).toBeNull();
  });

  it("closing the dialog confirms nothing and leaves the request waiting, to be discarded if wanted", async () => {
    status = { enabled: true, validity, link: link("pending") };
    await render();
    await press("Review and confirm");
    await press("Cancel", dialog()!);
    expect(writes()).toEqual([]);
    expect(container.textContent).toContain("Waiting for your confirmation");
    await press("Discard request");
    expect(writes()).toEqual([["DELETE", "", undefined]]);
  });

  it("a change of validity or of following asks again before it can be confirmed", async () => {
    status = { enabled: true, validity, link: link("pending") };
    await render();
    await press("Review and confirm");
    const select = dialog()!.querySelector("select")!;
    await act(async () => { select.value = "7"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle();
    await act(async () => { dialog()!.querySelector<HTMLInputElement>("input[type=checkbox]")!.click(); });
    await settle();
    expect(writes()).toEqual([["POST", "", { days: 7, live: false }], ["POST", "", { days: 30, live: true }]]);
  });

  it("shows a public link with its date and visits, and copies and opens the full address", async () => {
    status = { enabled: true, validity, link: link("public") };
    await render();
    expect(container.textContent).toContain("Public link");
    expect(container.textContent).toContain("Public until");
    expect(container.textContent).toContain("Visits: 3");
    await press("Copy link");
    await press("Open");
    const full = `${window.location.origin}${PATH}`;
    expect(writeText).toHaveBeenCalledWith(full);
    expect(openExternalLink).toHaveBeenCalledWith(full);
  });

  it("changes the address and takes the link down only after a second gesture", async () => {
    status = { enabled: true, validity, link: link("public") };
    await render();
    await press("New address");
    expect(writes()).toEqual([]);
    await press("New address", dialog()!);
    await press("Remove public link");
    await press("Remove public link", dialog()!);
    expect(writes()).toEqual([["POST", "/rotate", undefined], ["DELETE", "", undefined]]);
  });

  it("shortening applies at once; lengthening is confirmed first", async () => {
    status = { enabled: true, validity, link: link("public") };
    await render();
    const choose = async (value: string) => {
      const select = container.querySelector("select")!;
      await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
      await settle();
    };
    await choose("7");
    expect(writes()).toEqual([["PUT", "/expiry", { days: 7 }]]);
    await choose("90");
    expect(writes()).toHaveLength(1);
    await press("Confirm", dialog()!);
    expect(writes().at(-1)).toEqual(["PUT", "/expiry", { days: 90 }]);
  });

  it("asks for a new public version keeping how the link follows the page", async () => {
    status = { enabled: true, validity, link: link("public", { live: true }) };
    await render();
    expect(container.textContent).toContain("Updates when published with you");
    await press("Update public version");
    expect(writes()).toEqual([["POST", "", { live: true }]]);
  });

  it("says when it expired", async () => {
    status = { enabled: true, validity, link: link("expired", { expiresAt: Date.now() - DAY }) };
    await render();
    expect(container.textContent).toContain("Expired on");
    expect(named("Copy link")).toBeUndefined();
    expect(named("New address")).toBeUndefined();
    expect(named("Remove public link")).toBeDefined();
  });

  it("says when the organization switched links off, and still lets the person take it down", async () => {
    status = { enabled: false, validity, link: link("off") };
    await render();
    expect(container.textContent).toContain("Public links are turned off on this server");
    expect(named("Copy link")).toBeUndefined();
    expect(named("Update public version")).toBeUndefined();
    expect(named("Remove public link")).toBeDefined();
  });

  it("without the permission to publish, the person only sees, copies, opens and takes down", async () => {
    fixture.publish = false;
    status = { enabled: true, validity, link: link("public") };
    await render();
    expect(buttons(container).map((each) => each.textContent)).toEqual(["Copy link", "Open", "Remove public link"]);
    expect(container.querySelector("select")).toBeNull();
  });

  it("opens the frozen copy before confirming, at the address the server gives for it", async () => {
    status = { enabled: true, validity, link: link("pending") };
    await render();
    await press("Review and confirm");
    api.mockImplementation(async (path, init) => (path.endsWith("/preview") ? { ok: true, path: "/p/BBBBBBBBBBBBBBBBBBBBBB/" } : serve(path, init)));
    await press("See what will be public", dialog()!);
    expect(writes()).toEqual([["POST", "/preview", undefined]]);
    expect(openExternalLink).toHaveBeenCalledWith(`${window.location.origin}/p/BBBBBBBBBBBBBBBBBBBBBB/`);
    expect(dialog()).not.toBeNull();
  });

  it("changes the validity from the line that says it", async () => {
    status = { enabled: true, validity, link: link("public") };
    await render();
    const select = container.querySelector("[data-public-link-status] select")!;
    expect(select.getAttribute("aria-label")).toBe("Change validity");
  });

  it("words the card a bot's widening posts, waiting and answered", () => {
    const card = (action: "switch_on" | "set_validity", over: Record<string, unknown> = {}) => ({ title: "t", subtitle: "s", options: ["Confirm", "Cancel"], requestId: "r", tool: "page_links", publicLinkRequest: { action }, ...over });
    expect([titledCard(card("switch_on")), titledCardAction(card("switch_on")), titledCardAction(card("set_validity"))]).toEqual([true, "Turn public links on", "Keep it longer"]);
    expect([approvalCardOutcome(card("switch_on", { answered: "allow" })), approvalCardOutcome(card("set_validity", { answered: "allow" })), approvalCardOutcome(card("set_validity", { answered: "deny" }))])
      .toEqual(["Public links turned on", "Public link kept longer", "Cancelled"]);
  });

  it("shows the server's refusal", async () => {
    await render();
    api.mockImplementation(async (path, init) => {
      if (init?.method) throw new ApiError("Too big.", 413, { errorKey: "serverError.publicLink.limit" });
      return serve(path, init);
    });
    await press("Create public link");
    expect(container.querySelector("[role=alert]")?.textContent).toBeTruthy();
    expect(dialog()).toBeNull();
  });
});
