import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api: fixture.api }));

import { keyEntry, type KeyId } from "./key-catalog";
import { saveKey } from "./key-save";

const SLOTS: Array<[KeyId, string]> = [
  ["openai", "openaiApiKey"], ["anthropic", "anthropicApiKey"], ["openrouter", "openrouterApiKey"], ["mistral", "mistralApiKey"], ["minimax", "minimaxApiKey"], ["cerebras", "cerebrasApiKey"],
  ["groq", "groqApiKey"], ["greenference", "greenferenceApiKey"], ["modelgo", "modelgoApiKey"], ["meta", "metaApiKey"], ["deepseek", "deepseekApiKey"], ["openaiCompat", "openaiCompatApiKey"],
];

beforeEach(() => fixture.api.mockReset().mockResolvedValue({}));
afterEach(() => vi.unstubAllGlobals());

describe("saving an AI provider key", () => {
  it.each(SLOTS)("uses the server's config for %s", async (id) => {
    vi.stubGlobal("window", {});
    await saveKey(keyEntry(id).target!, "fixture-key", false);
    expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/config", { method: "PUT", body: JSON.stringify(keyEntry(id).target!.patch("fixture-key", false)) });
  });
});

describe("saving or removing the Composio key", () => {
  it("drops the connected apps this page holds, so the next Apps open reads the new key's apps", async () => {
    vi.stubGlobal("window", {});
    const { preloadConnectedApps } = await import("@/lib/connected-apps");
    fixture.api.mockImplementation(async (path: string) => path === "/api/connectors/connected" ? { services: {} } : {});
    expect(Object.keys((await preloadConnectedApps()).services)).toEqual([]);
    await saveKey(keyEntry("composio").target!, "uak_fixture", true);
    fixture.api.mockImplementation(async (path: string) => path === "/api/connectors/connected"
      ? { services: { gmail: { connected: true, pending: false, status: "ACTIVE", accounts: [] } } } : {});
    expect(Object.keys((await preloadConnectedApps()).services)).toEqual(["gmail"]);
    await saveKey(keyEntry("composio").target!, "", false);
    fixture.api.mockImplementation(async (path: string) => path === "/api/connectors/connected" ? { services: {} } : {});
    expect(Object.keys((await preloadConnectedApps()).services)).toEqual([]);
  });
});
