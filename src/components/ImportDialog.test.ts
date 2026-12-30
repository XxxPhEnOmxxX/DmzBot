// @vitest-environment happy-dom
import { closedLine } from "@/lib/template-share";
import { ApiError } from "@/state/api";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TemplateCard, TemplateDetails } from "../../shared/share-card";

const dispatch = vi.fn();
const api = vi.fn(async (_path: string, _init?: RequestInit): Promise<unknown> => ({}));
const place: { state: { config?: { team?: { id: string; name: string } } }; admin: boolean | null } = { state: {}, admin: null };
vi.mock("@/state/store", async () => {
  const { createContext } = await import("react");
  return { StoreContext: createContext(null), useStore: () => ({ state: place.state, dispatch }), api: (path: string, init?: RequestInit) => api(path, init) };
});
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => place.admin }));
const openLink = vi.fn(async (_url: string) => {});
vi.mock("@/lib/app-links", () => ({ openExternalLink: (url: string) => openLink(url) }));
const { ImportDialog } = await import("./ImportDialog");
const { ShareTemplateDialog } = await import("./ShareTemplateDialog");

const details: TemplateDetails = {
  scope: "bot", name: "Quill", tagline: "Writes outreach.", bots: [{ key: "quill", name: "Quill", color: "purple", skills: [] }],
  skills: [], routines: [], apps: [{ label: "Gmail" }], groupChats: [],
};
const LINK = "https://github.com/xxxphenomxxx/dmzbot-teams/tree/abc123/teams/quill";

function mount(element: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(element));
  return { unmount: () => { root.unmount(); container.remove(); } };
}
const button = (label: string) => [...document.querySelectorAll("button")].find((each) => each.textContent?.trim() === label);
const typeInto = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

afterEach(() => { vi.clearAllMocks(); document.body.innerHTML = ""; place.state = {}; place.admin = null; });

describe("Import", () => {
  it("previews a pasted GitHub link, then adds it and says how many apps to connect", async () => {
    api.mockImplementation(async (path: string) => path.endsWith("?preview=1")
      ? { details }
      : { name: "Quill", section: "", bots: [{ id: "b1", name: "Quill" }], appsToConnect: 1 });
    const onAdded = vi.fn();
    const view = mount(createElement(ImportDialog, { onClose: vi.fn(), onAdded }));
    try {
      expect(document.body.textContent).toContain("Paste a GitHub link");
      expect(document.body.textContent).toContain("Choose folder…");
      typeInto(document.querySelector<HTMLInputElement>("[data-import-form] input:not([type=file])")!, LINK);
      await vi.waitFor(() => expect(button("Open")!.disabled).toBe(false));
      button("Open")!.click();
      await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/api/share/import?preview=1", { method: "POST", body: JSON.stringify({ url: LINK }) }));
      await vi.waitFor(() => expect(document.body.textContent).toContain("Apps to connect"));
      button("Add")!.click();
      await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/api/share/import", { method: "POST", body: JSON.stringify({ url: LINK }) }));
      await vi.waitFor(() => expect(onAdded).toHaveBeenCalledWith(`Added · 1 app to connect. ${closedLine()}`));
      expect(dispatch).toHaveBeenCalledWith({ type: "botAdded", bot: { id: "b1", name: "Quill" } });
      expect(dispatch).toHaveBeenCalledWith({ type: "select", id: "b1" });
    } finally { view.unmount(); }
  });

  const team = { creates: true, brief: "Sell what was asked for.\n\nNever promise a date.", leader: { key: "quill", name: "Quill" } };
  const previewing = async (answer: unknown) => {
    api.mockImplementation(async (path: string) => path.endsWith("?preview=1") ? { details, team: answer } : { name: "Quill", section: "", bots: [], appsToConnect: 0, ...((answer as { creates: boolean }).creates ? { group: "Quill" } : { loose: true }) });
    const onAdded = vi.fn();
    const view = mount(createElement(ImportDialog, { initialUrl: LINK, onClose: vi.fn(), onAdded }));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Apps to connect"));
    return { view, onAdded };
  };
  const added = () => JSON.parse(api.mock.calls.find(([path]) => path === "/api/share/import")![1]!.body as string);

  it("shows a team's whole brief and sends it and the leader back only when the person ticks them", async () => {
    const plain = await previewing(team);
    try {
      expect(document.querySelector("[data-import-brief]")!.textContent).toBe(team.brief);
      expect([...document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].map((box) => box.checked)).toEqual([false, false]);
      button("Add")!.click();
      await vi.waitFor(() => expect(plain.onAdded).toHaveBeenCalledWith(`Added. ${closedLine()}`));
      expect(added()).toEqual({ url: LINK });
    } finally { plain.view.unmount(); }
    vi.clearAllMocks();
    const agreed = await previewing(team);
    try {
      for (const box of document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) box.click();
      button("Add")!.click();
      await vi.waitFor(() => expect(agreed.onAdded).toHaveBeenCalled());
      expect(added()).toEqual({ url: LINK, brief: team.brief, leader: "quill" });
    } finally { agreed.view.unmount(); }
  });

  it("says the bots come in with no group and the brief stays out, to who may not manage groups", async () => {
    const { view, onAdded } = await previewing({ ...team, creates: false });
    try {
      expect(document.body.textContent).toContain("Whoever manages groups can group them.");
      expect(document.body.textContent).toContain("Never promise a date.");
      expect(document.querySelectorAll("input[type=checkbox]")).toHaveLength(0);
      button("Add")!.click();
      await vi.waitFor(() => expect(onAdded).toHaveBeenCalledWith(`Added · in no group yet. ${closedLine()}`));
      expect(added()).toEqual({ url: LINK });
    } finally { view.unmount(); }
  });

  // 2026-12-27-89, T12: what a package asks to have connected. One yes for the whole list, nothing ticked to begin with.
  const needs = [{ agent: "quill", name: "<b>Quill</b>", needs: ["web", "computer"] }, { agent: "scout", name: "Scout", needs: ["dmzbot-docs"] }];
  const asking = async (add: (init: RequestInit) => Promise<unknown> = async () => ({ name: "Quill", section: "", bots: [], appsToConnect: 0 })) => {
    api.mockImplementation(async (path: string, init?: RequestInit) => path.endsWith("?preview=1") ? { details, needs } : add(init!));
    const view = mount(createElement(ImportDialog, { initialUrl: LINK, onClose: vi.fn(), onAdded: vi.fn() }));
    await vi.waitFor(() => expect(document.querySelector("[data-import-needs]")).not.toBeNull());
    return view;
  };
  const box = () => document.querySelector<HTMLInputElement>("[data-import-needs] input[type=checkbox]")!;

  it("lists what each bot asks by our names, with the file's name as text, and connects nothing unless ticked", async () => {
    const view = await asking();
    try {
      const shown = document.querySelector("[data-import-needs]")!;
      expect(shown.textContent).toContain("The file says: <b>Quill</b>");
      expect(shown.querySelector("b")).toBeNull();
      expect([...shown.querySelectorAll("li li")].map((item) => item.textContent)).toEqual(["Web", "Computer", "DmzBot Docs skill"].map((label) => expect.stringMatching(new RegExp(label, "i"))));
      expect(box().checked).toBe(false);
      button("Add")!.click();
      await vi.waitFor(() => expect(added()).toEqual({ url: LINK }));
    } finally { view.unmount(); }
  });

  it("sends back the whole list as it was shown once ticked", async () => {
    const view = await asking();
    try {
      box().click();
      button("Add")!.click();
      await vi.waitFor(() => expect(added()).toEqual({ url: LINK, needs: { quill: ["web", "computer"], scout: ["dmzbot-docs"] } }));
    } finally { view.unmount(); }
  });

  it("reads the package again, unticked, when the server says it changed", async () => {
    const view = await asking(async () => { throw new ApiError("This template changed since you read it. Open it again.", 409); });
    try {
      box().click();
      button("Add")!.click();
      await vi.waitFor(() => expect(api.mock.calls.filter(([path]) => path === "/api/share/import?preview=1")).toHaveLength(2));
      await vi.waitFor(() => expect(document.querySelector("[role=alert]")?.textContent).toContain("changed since you read it"));
      expect(box().checked).toBe(false);
    } finally { view.unmount(); }
  });

  it("opens the deep link's address at once and shows the server's sentence when it can't be read", async () => {
    api.mockRejectedValue(new Error("That GitHub folder has no bot.md or team.md."));
    const view = mount(createElement(ImportDialog, { initialUrl: LINK, onClose: vi.fn(), onAdded: vi.fn() }));
    try {
      await vi.waitFor(() => expect(document.body.textContent).toContain("That GitHub folder has no bot.md or team.md."));
      expect(api).toHaveBeenCalledWith("/api/share/import?preview=1", { method: "POST", body: JSON.stringify({ url: LINK }) });
    } finally { view.unmount(); }
  });

  it("in a browser, Choose folder opens the browser's own folder picker", () => {
    const view = mount(createElement(ImportDialog, { onClose: vi.fn(), onAdded: vi.fn() }));
    const picker = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const opened = vi.spyOn(picker, "click");
    try {
      button("Choose folder…")!.click();
      expect(opened).toHaveBeenCalledOnce();
      expect(api).not.toHaveBeenCalled();
    } finally { view.unmount(); }
  });
});

describe("a department's Share", () => {
  const card: TemplateCard = {
    id: "tpl2", scope: "team", name: "Sales desk", tagline: "Leads in, replies out.",
    avatars: [{ key: "morgan", name: "Morgan", color: "teal" }, { key: "quill", name: "Quill", color: "purple" }],
    counts: { bots: 2, skills: 1, routines: 1, apps: 0 }, redacted: 0, skipped: [], status: "draft",
  };

  it("makes the template at once and publishes it to the community as a second step, then shows the link and the pull request", async () => {
    api.mockImplementation(async (path: string) => path === "/api/share/export" ? card
      : { ...card, status: "published", link: LINK, prUrl: "https://github.com/xxxphenomxxx/dmzbot-teams/pull/9" });
    const view = mount(createElement(ShareTemplateDialog, { target: { group: "Sales desk", name: "Sales desk" }, onClose: vi.fn() }));
    try {
      await vi.waitFor(() => expect(document.body.textContent).toContain("2 bots · 1 skill · 1 routine (paused)"));
      expect(api).toHaveBeenCalledWith("/api/share/export", { method: "POST", body: JSON.stringify({ group: "Sales desk" }) });
      expect(document.querySelector("input[type=checkbox]")).toBeNull();
      expect(document.body.textContent).not.toContain("Publishing makes it public on GitHub.");
      button("Publish to community…")!.click();
      await vi.waitFor(() => expect(document.body.textContent).toContain("Publishing makes it public on GitHub."));
      expect(api).toHaveBeenCalledTimes(1);
      button("Publish to community")!.click();
      await vi.waitFor(() => expect(document.body.textContent).toContain("View pull request"));
      expect(document.body.textContent).toContain("Copy link");
    } finally { view.unmount(); }
  });

  it("publishes to the person's own repository as a pull request, or says to connect GitHub in Apps first", async () => {
    place.admin = true;
    let connected = false;
    api.mockImplementation(async (path: string) => path === "/api/share/export" ? card
      : path === "/api/share/github" ? (connected ? { connected: true } : { connected: false, reason: "not_connected", error: "Connect GitHub in Apps first." })
      : { kind: "pull_request", url: "https://github.com/acme/playbooks/pull/3", link: "https://github.com/acme/playbooks/tree/dmzbot-sales-desk-abc123/sales-desk", branch: "dmzbot-sales-desk-abc123" });
    const view = mount(createElement(ShareTemplateDialog, { target: { group: "Sales desk", name: "Sales desk" }, onClose: vi.fn() }));
    try {
      await vi.waitFor(() => expect(button("Your GitHub repo…")).toBeTruthy());
      expect(button("Add to Acme's templates")).toBeUndefined();
      button("Your GitHub repo…")!.click();
      await vi.waitFor(() => expect(document.body.textContent).toContain("Connect GitHub in Apps first."));
      button("Open Apps")!.click();
      expect(dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true });
      await vi.waitFor(() => expect(document.querySelector("[data-template-repo=tpl2]")).toBeNull());
      connected = true;
      button("Your GitHub repo…")!.click();
      await vi.waitFor(() => expect(document.querySelector("[data-template-repo] form")).toBeTruthy());
      const [repo, folder] = [...document.querySelectorAll<HTMLInputElement>("[data-template-repo] input:not([type=checkbox])")];
      typeInto(repo!, "acme/playbooks");
      typeInto(folder!, "templates");
      await vi.waitFor(() => expect(button("Open pull request")!.disabled).toBe(false));
      button("Open pull request")!.click();
      await vi.waitFor(() => expect(document.body.textContent).toContain("Pull request opened from the branch dmzbot-sales-desk-abc123."));
      expect(api).toHaveBeenCalledWith("/api/share/tpl2/publish-repo", { method: "POST", body: JSON.stringify({ repo: "acme/playbooks", folder: "templates", direct: false }) });
      [...document.querySelectorAll("button")].find((each) => each.textContent?.includes("View pull request") && each.closest("footer"))!.click();
      expect(openLink).toHaveBeenCalledWith("https://github.com/acme/playbooks/pull/3");
    } finally { view.unmount(); }
  });

  it("shows the server's own sentence when GitHub is refused here, with no Open Apps", async () => {
    place.admin = true;
    api.mockImplementation(async (path: string) => path === "/api/share/export" ? card
      : { connected: false, reason: "refused", error: "Acme's rules turn GitHub off." });
    const view = mount(createElement(ShareTemplateDialog, { target: { group: "Sales desk", name: "Sales desk" }, onClose: vi.fn() }));
    try {
      await vi.waitFor(() => expect(button("Your GitHub repo…")).toBeTruthy());
      button("Your GitHub repo…")!.click();
      await vi.waitFor(() => expect(document.body.textContent).toContain("Acme's rules turn GitHub off."));
      expect(button("Open Apps")).toBeUndefined();
      expect(document.body.textContent).not.toContain("Connect GitHub in Apps first.");
    } finally { view.unmount(); }
  });

  it("says why it couldn't be made, with Try again", async () => {
    api.mockRejectedValueOnce(new Error("This department has no bots to share.")).mockResolvedValueOnce(card);
    const view = mount(createElement(ShareTemplateDialog, { target: { group: "Empty", name: "Empty" }, onClose: vi.fn() }));
    try {
      await vi.waitFor(() => expect(document.body.textContent).toContain("This department has no bots to share."));
      button("Try again")!.click();
      await vi.waitFor(() => expect(document.body.textContent).toContain("Publish to community"));
    } finally { view.unmount(); }
  });
});
