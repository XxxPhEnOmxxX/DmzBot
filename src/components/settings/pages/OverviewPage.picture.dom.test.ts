// @vitest-environment happy-dom
// Settings → Overview, in the browser against a server: the sidebar's picture row is there for whoever manages the
// server, who can choose an image, and it is not shown to anyone else.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const banner = vi.hoisted(() => ({ upload: vi.fn(async () => ({ ok: true })), config: { workspaceBanner: null as null | { version: string; width: number; height: number } }, can: true, instances: [] as unknown[] }));
vi.mock("@/lib/place-banner", async (original) => ({
  ...(await original<typeof import("@/lib/place-banner")>()),
  prepareBanner: async (file: Blob) => ({ ok: true, blob: file }), uploadBanner: banner.upload, removeBanner: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../settings-shell", () => ({ useSettingsShell: () => ({
  ctx: { desktop: false, advanced: true, client: false, home: false, here: true, cloud: false, admin: banner.can, can: () => banner.can },
  place: { kind: "server", name: "hetzner-1", color: null, named: true }, go: vi.fn(),
}) }));
vi.mock("../settings-place", () => ({ useSettingsPlace: () => ({ kind: "server", name: "hetzner-1", color: null, named: true }) }));
vi.mock("../../settings/settings-place", () => ({ useSettingsPlace: () => ({ kind: "server", name: "hetzner-1", color: null, named: true }) }));
vi.mock("@/state/store-select", () => ({
  useStoreDispatch: () => vi.fn(),
  useStoreSelector: (select: (state: unknown) => unknown) => select({ config: banner.config, instances: banner.instances }),
  sameFields: (a: unknown, b: unknown) => a === b,
}));
vi.mock("@/lib/use-permission", () => ({ useCan: () => banner.can }));
vi.mock("@/lib/connected-apps", () => ({ preloadConnectedApps: async () => ({ services: {} }) }));
vi.mock("../../BotSandboxRow", () => ({ BotSandboxRow: () => null }));
vi.mock("../../CustomDomainSettings", () => ({ CustomDomainSettings: () => null }));
vi.mock("../../DefaultBotControls", () => ({ DefaultBotSidebarRow: () => null }));
vi.mock("../../ServerUpdateRow", () => ({ ServerUpdateRow: () => null }));
vi.mock("../AdvancedSection", () => ({ AdvancedSection: () => null }));
const { setLocale } = await import("@/lib/i18n");
const { OverviewPage } = await import("./OverviewPage");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root | null = null;
beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); vi.clearAllMocks(); banner.can = true; banner.instances = []; banner.config = { workspaceBanner: null }; });
afterEach(async () => { await act(async () => root?.unmount()); root = null; host.remove(); });
const mount = async () => {
  root = createRoot(host);
  await act(async () => { root!.render(createElement(OverviewPage)); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};

it("an admin of the server sees the sidebar picture row and uploads an image from it", async () => {
  await mount();
  expect(host.querySelector("[data-place-picture]")?.getAttribute("data-place-picture")).toBe("none");
  expect(host.querySelector("[data-swatch]"), "no colour swatches in a browser").toBeNull();
  const use = [...host.querySelectorAll("button")].find((button) => button.textContent === "Use an image") as HTMLButtonElement;
  expect(use.disabled).toBe(false);
  const input = host.querySelector("[data-place-picture-input]") as HTMLInputElement;
  const file = new File(["png"], "beach.png", { type: "image/png" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); await Promise.resolve(); });
  await act(async () => { await Promise.resolve(); });
  expect(banner.upload).toHaveBeenCalledTimes(1);
});

it("someone who does not manage the server does not see the picture row at all", async () => {
  banner.can = false;
  banner.config = { workspaceBanner: { version: "v1", width: 1200, height: 300 } };
  await mount();
  expect(host.querySelector("[data-place-picture]")).toBeNull();
  expect(host.textContent).not.toContain("Sidebar picture");
});

it("counts as ready only an AI a bot can use, not one that is installed and signed out (2027-01-01-05)", async () => {
  const ai = (instanceId: string, authenticated: boolean) => ({ instanceId, driverKind: "codex", access: "subscription", snapshot: { state: "available", authenticated } });
  const said = async (...instances: unknown[]) => {
    banner.instances = instances;
    await mount();
    const text = host.querySelector('[data-glance="ai"]')?.textContent;
    await act(async () => root?.unmount());
    return text;
  };
  setLocale("pt-br");
  expect(await said(ai("chatgpt", false))).toContain("Adicione uma chave para começar");
  expect(await said(ai("chatgpt", false), ai("codex", true))).toContain("1 pronta");
  expect(await said(ai("chatgpt", true), ai("codex", true))).toContain("2 prontas");
  root = null;
});
