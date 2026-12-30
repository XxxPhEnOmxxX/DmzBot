// @vitest-environment happy-dom
// Server mode (2026-12-13-04): a bot's browser follows the conversation's audience, as on a Team Cloud, so every view
// of it names the conversation shown.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const identity = vi.hoisted(() => ({ state: { status: "loading" } as unknown }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity.state, currentIdentity: () => identity.state }));
const fixture = vi.hoisted(() => ({ bots: [] as Bot[] }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  api: vi.fn(() => new Promise(() => {})),
  useStore: () => ({
    state: { config: { browserProfiles: [], browserEngine: { cookieImport: true } }, bots: fixture.bots },
    dispatch: vi.fn(), flushBotPatches: vi.fn(),
  }),
}));
vi.mock("@/state/store-select", async (original) => ({
  ...await original<typeof import("@/state/store-select")>(),
  useStoreSelector: (select: (state: unknown) => unknown) => select({ config: { browserProfiles: [], browserEngine: { cookieImport: true } }, bots: fixture.bots }),
}));
vi.mock("@/lib/page-visible", () => ({ usePageVisible: () => true }));
vi.mock("@/lib/browser-pip", () => ({ supportsBrowserPictureInPicture: () => false, useBrowserPictureInPicture: () => "" }));
vi.mock("./browser/PasskeyNotice", () => ({ PasskeyNotice: () => null }));
const surface = vi.hoisted(() => ({ connect: null as null | ((target: unknown, events: unknown) => unknown) }));
vi.mock("./browser/StreamSurface", () => ({ StreamSurface: (props: { connect: typeof surface.connect }) => { surface.connect = props.connect; return null; } }));
const live = vi.hoisted(() => vi.fn());
vi.mock("@/lib/browser-stream-v1", async (original) => ({ ...await original<typeof import("@/lib/browser-stream-v1")>(), createLiveStreamClient: live }));
vi.mock("./SignedInSites", () => ({ SignedInSites: (props: { scope?: object }) => createElement("i", { "data-sites": JSON.stringify(props.scope ?? {}) }) }));

const { LiveBrowser } = await import("./BrowserPanel");
const { BrowserProfilesManager } = await import("./BrowserProfilesManager");
const { BrowserLogins } = await import("./bot-panel/browser-logins");

const bot: Bot = {
  id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "", notifications: true, color: "green",
  unread: false, messages: [], modelSelection: { instanceId: "claude", model: "test" },
};

let root: Root | null = null;
beforeEach(() => { fixture.bots = [bot]; live.mockReset(); });
afterEach(() => { flushSync(() => root?.unmount()); root = null; });

describe("the bot's browser in server mode", () => {
  const thread = "thread-scout";
  beforeEach(() => { identity.state = { status: "server", me: { person: { id: "u1", email: "ada@acme.test", name: "Ada" }, permissions: ["server.manage", "connectors.manage"] } }; });

  it("streams the panel's page for the conversation shown", () => {
    root = createRoot(document.body.appendChild(document.createElement("div")));
    flushSync(() => root!.render(createElement(LiveBrowser, { bot })));
    surface.connect!({ width: 800, height: 600 }, {});
    expect(live.mock.calls[0]![4]).toEqual({ threadId: thread });
  });

  it("lists the sign-ins of the conversation's browser among the profiles", () => {
    const html = renderToStaticMarkup(createElement(BrowserProfilesManager, { bot }));
    expect(html).toContain(`data-sites="{&quot;threadId&quot;:&quot;${thread}&quot;}"`);
  });

  it("offers Add login and no import from the person's own browser, whatever the config says", () => {
    const html = renderToStaticMarkup(createElement(BrowserLogins, { bot, browserEnabled: true, onOpenBrowser: () => {} }));
    expect(html).toContain('data-panel-action="add-login"');
    expect(html).not.toContain("import-login");
  });

  it("opens the browser from Add login, and says the browser is off in its place", () => {
    const onOpenBrowser = vi.fn(), host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    flushSync(() => root!.render(createElement(BrowserLogins, { bot, browserEnabled: true, onOpenBrowser })));
    flushSync(() => host.querySelector<HTMLElement>('[data-panel-action="add-login"]')!.click());
    expect(onOpenBrowser).toHaveBeenCalledOnce();
    flushSync(() => root!.render(createElement(BrowserLogins, { bot, browserEnabled: false, onOpenBrowser })));
    expect(host.textContent).toContain("Scout's browser is off.");
    expect(host.querySelector('[data-panel-action="add-login"]')).toBeNull();
    host.remove();
  });
});
