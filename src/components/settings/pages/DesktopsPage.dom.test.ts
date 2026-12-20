// @vitest-environment happy-dom
// The Local VM left the product: Desktops offers cloud desktops and your own servers only.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import { fullContext, searchSettings } from "../settings-index";
import { SettingsShellContext, type SettingsShell } from "../settings-shell";

const fx = vi.hoisted(() => ({ requests: [] as string[] }));
vi.mock("@/identity/use-identity", () => ({
  useIdentity: () => ({ status: "server", me: { permissions: ["bots.trust"] } }),
  currentIdentity: () => ({ status: "server", me: { permissions: ["bots.trust"] } }),
}));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (select: (state: { config: object }) => unknown) => select({ config: {} }) }));
vi.mock("@/state/team-people", () => ({ useCloudTeamPeople: () => null }));
vi.mock("@/lib/relay-server", async (original) => ({
  ...await original<typeof import("@/lib/relay-server")>(),
  serverFetch: async (url: string) => {
    fx.requests.push(String(url));
    return new Response(JSON.stringify({ configured: true, available: true, problem: null, vpsAliases: ["box"], instances: [] }), { status: 200, headers: { "content-type": "application/json" } });
  },
}));
vi.mock("../../BrowserSettingsRows", () => ({ BuiltInBrowserRow: () => null, BrowserIdleTimeoutRow: () => null, BrowserProxyRow: () => null, NewBrowserSettings: () => null }));
vi.mock("../../AppSettingsRows", () => ({ BrowserProfilesRow: () => null }));
vi.mock("../../SavedStepsRow", () => ({ SavedStepsRow: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { setLocale("en"); fx.requests.length = 0; });
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function draw(anchor: string | null) {
  const { DesktopsPage } = await import("./DesktopsPage");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const shell = { ctx: fullContext(), place: { name: "Acme" }, page: "desktops", anchor, go: () => {} } as unknown as SettingsShell;
  await act(async () => root.render(createElement(SettingsShellContext.Provider, { value: shell }, createElement(DesktopsPage))));
}

describe("the Desktops page without the Local VM", () => {
  it("lists cloud desktops and your own servers, and never asks for the Local VM", async () => {
    await draw("desktop-details");
    expect([...host.querySelectorAll("[data-desktop-kind]")].map((row) => row.getAttribute("data-desktop-kind"))).toEqual(["cloud", "servers"]);
    expect(host.textContent).not.toContain("Private desktops");
    await vi.waitFor(() => expect(host.textContent).toContain("Self-hosted VPS computers"));
    expect(host.textContent).toContain("Cloud desktops");
    expect(fx.requests).toContain("/api/computers/boxes");
    expect(fx.requests).toContain("/api/computers/vps");
    expect(fx.requests.filter((url) => url.includes("local-computer"))).toEqual([]);
  });

  it.each(["docker", "podman", "container", "sandbox", "private desktop"])("search for “%s” promises nothing on Desktops", (query) => {
    const hits = searchSettings(query, fullContext(), (entry) => t(entry.labelKey), (page) => t(page.labelKey));
    expect(hits.filter((hit) => hit.entry.page === "desktops")).toEqual([]);
  });
});
