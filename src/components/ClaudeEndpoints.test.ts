import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as store from "@/state/store";
import type { ProviderUse } from "../../shared/provider-use";
import { ProviderUseContext } from "./ProviderUse";
import { ClaudeEndpoints } from "./ClaudeEndpoints";

const endpoint = (extra: Record<string, unknown> = {}) => ({
  instanceId: "claude-endpoint-fixture",
  driverKind: "claudeAgent",
  displayName: "DeepSeek",
  access: "custom",
  snapshot: { state: "available" },
  models: { default: "deepseek-chat", options: [] },
  claudeEndpoint: {
    baseUrl: "https://api.deepseek.test/anthropic",
    models: ["deepseek-chat", "deepseek-reasoner"],
    tokenSaved: true, opusModel: "deepseek-reasoner", sonnetModel: "", haikuModel: "", smallFastModel: "",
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
  return renderToStaticMarkup(createElement(ProviderUseContext.Provider, { value: { uses, learn: () => {} } }, createElement(ClaudeEndpoints)));
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Claude custom endpoints settings", () => {
  it("offers the section with nothing configured yet", () => {
    const html = render([]);
    expect(html).toContain("Custom endpoint");
    expect(html).toContain("Run this account&#x27;s bots on DeepSeek, GLM or another host");
    expect(html).toContain("No custom endpoints yet.");
    expect(html).toContain("Add endpoint");
  });

  it("lists each endpoint's address, and never its token", () => {
    const html = render([endpoint()]);
    expect(html).toContain("DeepSeek");
    expect(html).toContain("https://api.deepseek.test/anthropic");
    expect(html).not.toContain("deepseek-chat");
    expect(html).not.toContain("deepseek-reasoner");
    expect(html).toContain("Edit");
    expect(html).toContain("Remove DeepSeek");
    // The API answer carries only whether a token is saved, so no field holds one.
    expect(html).not.toMatch(/tokenSaved|sk-/u);
  });

  it("writes out what holds it, as the server says, and waits to offer its removal", () => {
    const use = { bots: [{ name: "Kiwi", backup: true as const }], unseenBots: 0, conversations: [{ title: "Report", bot: "Kiwi" }], unseenConversations: 0, newBotDefault: false, running: false };
    const html = render([endpoint()], { "claude-endpoint-fixture": use });
    expect(html).toContain("Bots: Kiwi (backup model). Conversations with their own model: “Report” (Kiwi).");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Remove /);
    expect(render([endpoint()])).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Remove /);
  });
});
