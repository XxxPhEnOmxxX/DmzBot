import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreProvider, api, type Bot } from "@/state/store";
import { BotEditorContext } from "./BotEditorContext";

const fixture = vi.hoisted(() => ({ bots: [] as Bot[] }));
vi.mock("@/state/store-select", async (importOriginal) => (await import("@/testing/plain-store-select")).plainStoreSelect(await importOriginal()));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, bots: fixture.bots }, dispatch: vi.fn() }) };
});
vi.mock("@/lib/mcp-servers", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/mcp-servers")>(),
  useMcpServers: () => ({ servers: [] as Array<{ name: string; enabled: boolean }>, error: false, refresh: vi.fn() }),
}));

const { ProposalStatus } = await import("./ProposalStatus");
const { AccessSection } = await import("./AccessSection");
const { PermissionsSection } = await import("./PermissionsSection");

const CHIEF_COPY = "A bot that manages this one can propose this";
const OWNER_COPY = "Owner-only";

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "bot-1",
    threadId: "thread-1",
    name: "Scout",
    title: "Scout",
    description: "",
    notifications: false,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

function makeDerived(): ReturnType<typeof import("./useBotSettingsDerived").useBotSettingsDerived> {
  return {
    patch: vi.fn(),
    engine: undefined,
    approvalMode: "ask",
    trustedModesAvailable: false,
    canCoordinate: false,
    canUseConnectedApps: true,
    connectedAppsConfigured: true,
    connectedAppsEnabled: true,
    connectorGrantState: "full",
    canUseBrowser: false,
    desktopBrowser: false,
    browserBlockedOnWindows: false,
    browserFeature: true,
    browserAllowed: true,
    browserEnabled: false,
    browserSelectable: false,
    browserDisabledReason: "The built-in browser needs the DmzBot desktop app",
    sectionName: "General",
    botRoutines: [],
    activeBotRoutines: 0,
    localSelectable: false,
    localDisabledReason: null,
    activeState: "idle",
  } as ReturnType<typeof import("./useBotSettingsDerived").useBotSettingsDerived>;
}

function renderMarker(bot: Bot, kind: "chief" | "owner") {
  return renderToStaticMarkup(
    createElement(StoreProvider, null, createElement(ProposalStatus, { bot, kind })),
  );
}

describe("ProposalStatus", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
    fixture.bots = [];
  });
  afterEach(() => vi.unstubAllGlobals());

  const lead = makeBot({ id: "lead", name: "Atlas" });
  const covered = makeBot({ leadIds: ["lead"] });

  it("shows both markers when a coordinator leads the bot", () => {
    fixture.bots = [covered, lead];
    expect(renderMarker(covered, "chief")).toContain(CHIEF_COPY);
    expect(renderMarker(covered, "owner")).toContain(OWNER_COPY);
  });

  it("hides both markers when nobody leads the bot, a saved Chief included", () => {
    fixture.bots = [makeBot(), makeBot({ id: "chief-1", chiefOfStaff: true })];
    expect(renderMarker(makeBot(), "chief")).toBe("");
    expect(renderMarker(makeBot(), "owner")).toBe("");
  });

  it("hides markers when the bot is its own only coordinator, or the coordinator is archived or not shown here", () => {
    fixture.bots = [makeBot({ leadIds: ["bot-1"] })];
    expect(renderMarker(makeBot({ leadIds: ["bot-1"] }), "chief")).toBe("");
    fixture.bots = [covered, makeBot({ id: "lead", hidden: true })];
    expect(renderMarker(covered, "chief")).toBe("");
    fixture.bots = [covered];
    expect(renderMarker(covered, "chief")).toBe("");
  });

  it("hides markers in the new-bot draft editor", () => {
    fixture.bots = [covered, lead];
    const markup = renderToStaticMarkup(createElement(
      BotEditorContext.Provider,
      { value: { request: api, draft: true } },
      createElement(ProposalStatus, { bot: covered, kind: "chief" }),
    ));
    expect(markup).toBe("");
  });
});

describe("Edit Profile boundary markers in sections", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
    fixture.bots = [];
  });
  afterEach(() => vi.unstubAllGlobals());

  it("marks the Access groups: working folder coordinator-proposable, works-on owner-only", () => {
    const led = makeBot({ leadIds: ["lead"] });
    fixture.bots = [led, makeBot({ id: "lead" })];
    const markup = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(AccessSection, { bot: led, derived: makeDerived() })),
    );
    expect(markup).toContain(
      'Where this bot runs its shell and file tools.</div><div class="mt-1 text-[12px] leading-snug text-ink-secondary">A bot that manages this one can propose this',
    );
    expect(markup).toContain(
      'Where Scout works: Chooses for you</div><div class="mt-1 text-[12px] leading-snug text-ink-secondary">Owner-only',
    );
    expect(markup).toContain("Inbound triggers wired to this bot.");
  });

  it("shows no Access markers without a coordinator", () => {
    fixture.bots = [makeBot()];
    const markup = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(AccessSection, { bot: makeBot(), derived: makeDerived() })),
    );
    expect(markup).not.toContain(CHIEF_COPY);
    expect(markup).not.toContain(OWNER_COPY);
  });


  it("shows no Permissions markers without a coordinator", () => {
    fixture.bots = [makeBot({ chiefOfStaff: true })];
    const markup = renderToStaticMarkup(
      createElement(StoreProvider, null, createElement(PermissionsSection, { bot: makeBot({ chiefOfStaff: true }), derived: makeDerived() })),
    );
    expect(markup).not.toContain(CHIEF_COPY);
    expect(markup).not.toContain(OWNER_COPY);
  });
});
