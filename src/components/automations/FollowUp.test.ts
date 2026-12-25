// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ link: null as unknown, api: vi.fn() }));
vi.mock("@/state/api", async (importOriginal) => ({ ...await importOriginal<typeof import("@/state/api")>(), api: (...args: unknown[]) => fixture.api(...args) }));

const { PendingPage } = await import("./PendingPage");
const tick = () => new Promise((done) => setTimeout(done, 0));
const PAGE = { pageId: "abcdefghij0123456789", requestId: "req1" };

async function show() {
  fixture.api.mockImplementation(async (path: string) => (path.endsWith("/preview") ? { path: "/p/token/" } : { enabled: true, validity: {}, link: fixture.link }));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => root.render(createElement(PendingPage, { page: PAGE })));
  await tick();
  return () => flushSync(() => root.unmount());
}

afterEach(() => { document.body.innerHTML = ""; fixture.api.mockReset(); });

describe("the files of a page that waits for its person", () => {
  it("lists what would go public and opens the copy", async () => {
    fixture.link = { pending: { requestId: "req1", files: ["index.html", "data.csv"] } };
    const unmount = await show();
    await vi.waitFor(() => expect(document.body.textContent).toContain("index.html"));
    expect(document.body.textContent).toContain("data.csv");
    expect(document.querySelector("button")!.textContent).toContain("See what will be public");
    unmount();
  });

  it("shows nothing when the request is no longer the one that waits", async () => {
    fixture.link = { pending: { requestId: "other", files: ["index.html"] } };
    const unmount = await show();
    expect(document.body.textContent).toBe("");
    unmount();
  });
});

describe("the wait for a public page", () => {
  it("says what it is in words, not the tool's name", async () => {
    fixture.api.mockResolvedValue({ enabled: true, validity: {}, link: null });
    const { FollowUp } = await import("./FollowUp");
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    const followUp = { events: [], responsible: { name: "Marta", you: true }, pendings: [{ id: "p", cls: "send-pay", tool: "publish_page", target: "Offer", reason: "outside-mandate", at: 1, expiresAt: 2, mine: true, page: PAGE }] };
    flushSync(() => root.render(createElement(FollowUp, { automation: { id: "r1" }, followUp, reload: () => {} } as never)));
    expect(document.body.textContent).toContain("Make the page public · Offer");
    expect(document.body.textContent).not.toContain("publish_page");
    flushSync(() => root.unmount());
  });
});

describe("a request to another agent", () => {
  it("says whom it asked, and whom it could not ask and why", async () => {
    const { FollowUp } = await import("./FollowUp");
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    const event = (type: string, more: object) => ({ type, subject: { kind: "routine", id: "r1" }, tool: "coordinate_bots", source: "Stock", at: 1, count: 1, needsAttention: false, ...more });
    const followUp = { events: [event("peer-asked", {}), event("mandate-refused", { reason: "outside-mandate" })], responsible: { name: "Marta", you: true }, pendings: [] };
    flushSync(() => root.render(createElement(FollowUp, { automation: { id: "r1" }, followUp, reload: () => {} } as never)));
    expect(document.body.textContent).toContain("Asked another agent · Stock");
    expect(document.body.textContent).toContain("Refused · Stock · outside the mandate");
    expect(document.body.textContent).not.toContain("coordinate_bots");
    flushSync(() => root.unmount());
  });
});
