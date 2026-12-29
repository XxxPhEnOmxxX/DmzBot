import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", () => ({ api }));
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
afterEach(() => { vi.resetModules(); api.mockReset(); });

it("hands on the apps each person connects for themselves, read now or kept, and says none where there are none", async () => {
  const { preloadConnectedApps, rememberConnectorStatus } = await import("./connected-apps");
  api.mockResolvedValue({ services: {}, personApps: ["gmail"] });
  expect(await preloadConnectedApps(true)).toEqual({ services: {}, authoritative: true, personApps: ["gmail"] });
  // The Apps panel's own save of what it shows keeps them.
  rememberConnectorStatus({ slack: { connected: true } }, true);
  expect(await preloadConnectedApps()).toEqual({ services: { slack: { connected: true } }, authoritative: true, personApps: ["gmail"] });
  api.mockResolvedValue({ services: {} });
  expect(await preloadConnectedApps(true)).toEqual({ services: {}, authoritative: true });
});
