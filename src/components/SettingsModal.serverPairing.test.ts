import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettingsSection } from "@/state/store";
import { SettingsModal } from "./SettingsModal";
import { preloadSettingsPage } from "./settings/pages/SettingsPageBody";

beforeAll(() => preloadSettingsPage("devices"));

// These pin the card as always offered; the server decides who may act.
const fixture = vi.hoisted(() => ({ section: "phone" as AppSettingsSection, config: undefined as { cloudHome?: boolean } | undefined }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => true, setAdvancedMode: () => {} }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: {} }) }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => true }));

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(),
  useStore: () => ({ state: { appSettingsSection: fixture.section, config: fixture.config, instances: [], bots: [] }, dispatch: vi.fn() }),
}));
vi.mock("./CustomDomainSettings", () => ({ CustomDomainSettings: () => null }));
vi.mock("./settings/pages/DevicesPage", () => ({ DevicesPage: () => "DEVICES_PAGE" }));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.section = "phone";
  fixture.config = undefined;
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const render = () => renderToStaticMarkup(createElement(SettingsModal));

describe("the old phone section, opened by a link or a saved widget", () => {
  it("opens Devices on a hosted server reached from a browser (no window.ogb), with no pairing card of its own", () => {
    vi.stubGlobal("window", {});
    const html = render();
    expect(html).toContain('data-settings-page-open="devices"');
    expect(html).toContain("DEVICES_PAGE");
  });

  it("is Devices on a server's own page, never Phone & devices", () => {
    vi.stubGlobal("window", {});
    const html = render();
    expect(html).toContain(">Devices<");
    expect(html).not.toContain("Phone &amp; devices");
    expect(html).not.toContain("This server");
  });
});
