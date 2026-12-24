import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as store from "@/state/store";
import type { ProviderUse } from "../../shared/provider-use";
import { ProviderUseContext } from "./ProviderUse";
import { ClaudeBedrockEndpoints } from "./ClaudeBedrock";

const bedrock = (extra: Record<string, unknown> = {}) => ({
  instanceId: "claude-bedrock-fixture",
  driverKind: "claudeAgent",
  displayName: "Claude on Bedrock",
  access: "custom",
  snapshot: { state: "available" },
  models: { default: "", options: [] },
  claudeBedrock: {
    awsProfile: "theiconic-claude-primary",
    awsRegion: "us-east-1",
    model: "global.anthropic.claude-sonnet-5-5", models: ["global.anthropic.claude-sonnet-5-5"],
    opusModel: "au.anthropic.claude-opus-5-5", sonnetModel: "", haikuModel: "", smallFastModel: "",
  },
  ...extra,
}) as unknown as store.InstanceInfo;

function render(instances: store.InstanceInfo[], uses: Record<string, ProviderUse> = {}) {
  vi.stubGlobal("window", {});
  vi.spyOn(store, "useStore").mockReturnValue({
    state: { ...store.initialState, instances, bots: [] },
    dispatch: vi.fn(),
    flushBotPatches: vi.fn(),
    refreshInstances: vi.fn(),
    refreshModels: vi.fn(),
  } as unknown as ReturnType<typeof store.useStore>);
  return renderToStaticMarkup(createElement(ProviderUseContext.Provider, { value: { uses, learn: () => {} } }, createElement(ClaudeBedrockEndpoints)));
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Claude on Amazon Bedrock settings", () => {
  it("offers the section with nothing configured yet", () => {
    const html = render([]);
    expect(html).toContain("Amazon Bedrock");
    expect(html).toContain("No Amazon Bedrock engines yet.");
    expect(html).toContain("Add Amazon Bedrock");
  });

  it("lists each engine's profile and region, and never a model id outside the form", () => {
    const html = render([bedrock()]);
    expect(html).toContain("Claude on Bedrock");
    expect(html).toContain("Bedrock");
    expect(html).toContain("theiconic-claude-primary");
    expect(html).toContain("us-east-1");
    expect(html).toContain("Edit");
    expect(html).toContain("Remove Claude on Bedrock");
    expect(html).not.toContain("au.anthropic.claude-opus-5-5");
  });

  it("writes out what holds it, as the server says, and waits to offer its removal", () => {
    const use = { bots: [{ name: "Kiwi", backup: true as const }], unseenBots: 0, conversations: [{ title: "Report", bot: "Kiwi" }], unseenConversations: 0, newBotDefault: false, running: false };
    const html = render([bedrock()], { "claude-bedrock-fixture": use });
    expect(html).toContain("Bots: Kiwi (backup model). Conversations with their own model: “Report” (Kiwi).");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Remove /);
    expect(render([bedrock()])).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Remove /);
  });
});
