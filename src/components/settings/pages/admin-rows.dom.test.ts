// @vitest-environment happy-dom
// Overview and You and your bots leave out what the route behind it would refuse: each row by its own area's permission.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../../../shared/identity/permissions";

const held = vi.hoisted(() => ({ permissions: [] as string[], config: {} as Record<string, unknown> }));
vi.mock("@/identity/use-identity", () => {
  const state = () => ({ status: "server", me: { person: { id: "p1", email: "ana@acme.test" }, permissions: held.permissions } });
  return { useIdentity: state, currentIdentity: state };
});
vi.mock("@/state/store-select", () => ({
  useStoreSelector: (select: (state: unknown) => unknown) => select({ config: held.config, instances: [] }),
  useStoreDispatch: () => vi.fn(),
}));
const marker = vi.hoisted(() => (name: string) => () => `MARKER:${name};`);
vi.mock("../../CustomDomainSettings", () => ({ CustomDomainSettings: marker("address") }));
vi.mock("../../AppSettingsRows", () => ({ NewBotEffortRow: marker("effort"), ExperimentalFeaturesRow: marker("early") }));
vi.mock("../../NewBotDialog", () => ({ DefaultBotSettings: () => null }));
vi.mock("../../RoomTurnTimeoutSettings", () => ({ RoomTurnTimeoutSettings: marker("group-turns") }));
vi.mock("../../McpCallTimeoutSettings", () => ({ McpCallTimeoutSettings: marker("tool-time") }));
vi.mock("../../ThreadConcurrencySettings", () => ({ ThreadConcurrencySettings: marker("parallel") }));
vi.mock("../../CacheKeepWarmSettings", () => ({ CacheKeepWarmSettings: marker("keep-warm") }));
vi.mock("../../SkillsSection", () => ({ SkillsSection: marker("skills") }));
vi.mock("../../TeammateSkillsSettings", () => ({ TeammateSkillsSettings: () => null }));
vi.mock("../../ProfileSettings", () => ({ ProfileFields: () => null }));
vi.mock("../../AwayEmailsSetting", () => ({ AwayEmailsSetting: () => null }));
vi.mock("../../RemoteTeammatesSettings", () => ({ RemoteTeammatesSettings: () => null }));
vi.mock("../CapabilityProfilesSettings", () => ({ CapabilityProfilesSettings: () => null }));
vi.mock("../AdvancedSection", () => ({
  AdvancedSection: ({ children }: { children: React.ReactNode }) => children,
  AdvancedPagePart: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("../../ServerUpdateRow", () => ({ ServerUpdateRow: () => null }));
vi.mock("../../PlacePicture", () => ({ PlacePicture: () => null }));
vi.mock("../settings-shell", () => ({
  useSettingsShell: () => ({ ctx: { desktop: false, client: false, advanced: true, can: (p: string) => held.permissions.includes(p) }, place: { name: "Acme", kind: "server" }, go: vi.fn() }),
}));

const { BotsPage } = await import("./BotsPage");
const { OverviewPage } = await import("./OverviewPage");
const { setLocale, t } = await import("@/lib/i18n");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { held.config = {}; setLocale("en"); host = document.createElement("div"); root = createRoot(host); vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {}))); });
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const draw = (page: typeof BotsPage, permissions: Permission[]) => {
  held.permissions = permissions;
  act(() => root.render(createElement(page)));
  return host.textContent ?? "";
};

describe("You and your bots", () => {
  it("shows a person with no administrative permission none of New bots, Limits or early features", () => {
    const text = draw(BotsPage, []);
    expect(text).not.toContain("MARKER:");
    for (const title of ["settings.bots.newBots", "settings.simple.more.limits"] as const) expect(text, title).not.toContain(t(title));
  });

  it.each([
    ["server.manage", ["effort", "group-turns", "parallel", "early"]],
    ["connectors.manage", ["tool-time"]],
    ["providers.manage", ["keep-warm"]],
  ] as const)("shows who holds %s the rows its routes take, and no others", (permission, rows) => {
    const text = draw(BotsPage, [permission]);
    expect([...text.matchAll(/MARKER:([a-z-]+);/g)].map((match) => match[1])).toEqual(rows);
  });
});

describe("the Skills section, with the skills library on", () => {
  it("is only for who manages the server, whose routes it calls", () => {
    held.config = { features: { skillsLibrary: true } };
    expect(draw(BotsPage, [])).not.toContain("MARKER:skills;");
    expect(draw(BotsPage, ["bots.manage", "connectors.manage", "providers.manage"])).not.toContain("MARKER:skills;");
    expect(draw(BotsPage, ["server.manage"])).toContain("MARKER:skills;");
  });
});

describe("Overview's Address", () => {
  it("is only for who manages the server", () => {
    expect(draw(OverviewPage, [])).not.toContain("MARKER:address;");
    expect(draw(OverviewPage, ["server.manage"])).toContain("MARKER:address;");
  });
});
