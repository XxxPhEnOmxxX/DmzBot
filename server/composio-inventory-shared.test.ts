import type { AppConfig } from "./config.ts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetInventories } from "./composio-inventory-cache.ts";
import { authorizeService, connectionChanges, connectionStartedAt, connectedServicesInventory, connectionStatus, removeAccount, removeService, sharedConnectedInventory } from "./composio.ts";
import { startFakeCatalogService, waitedOnService, type FakeCatalogService, fakeProjectConfig } from "./testing/fake-catalog-service.ts";

let fake: FakeCatalogService;
let installation = 0;
let cfg: AppConfig;
let clock = 0;
const later = (ms: number) => { clock += ms; };
const reads = () => fake.requests.connected;

beforeAll(async () => {
  fake = await startFakeCatalogService();
});
afterAll(async () => {
  await fake.close();
});
beforeEach(() => {
  const start = Date.now();
  clock = 0;
  vi.spyOn(Date, "now").mockImplementation(() => start + clock);
  Object.assign(fake, { down: false, connected: { gmail: { connected: true, status: "ACTIVE" } }, inventoryComplete: undefined });
  installation += 1;
  cfg = fakeProjectConfig(installation);
  vi.stubEnv("OMB_COMPOSIO_API", fake.url);
  vi.stubEnv("OMB_COMPOSIO_TOOLKITS_API", fake.url);
  fake.requests.connected = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  forgetInventories();
  vi.restoreAllMocks();
});

describe("the connected-apps inventory the Apps page reads", () => {
  it("is read once for readers one after another, and once for readers asking together", async () => {
    for (let read = 0; read < 5; read += 1) {
      expect(await sharedConnectedInventory(cfg)).toMatchObject({ complete: true, services: { gmail: { connected: true } } });
    }
    expect(reads()).toBe(1);

    later(21_000);
    const together = await waitedOnService(fake, () => Promise.all(Array.from({ length: 5 }, () => sharedConnectedInventory(cfg))));
    expect(together.waited).toBe(true);
    expect(reads()).toBe(2);
  });

  it("reads again for Refresh, and leaves the plain read uncached for a bot's own checks", async () => {
    await sharedConnectedInventory(cfg);
    await sharedConnectedInventory(cfg, { fresh: true });
    expect(reads()).toBe(2);
    await sharedConnectedInventory(cfg);
    expect(reads()).toBe(2);
    await connectedServicesInventory(cfg);
    await connectedServicesInventory(cfg);
    expect(reads()).toBe(4);
  });

  it.each([
    ["a connection is started", () => authorizeService(cfg, "slack")],
    ["an app is removed", () => removeService(cfg, "gmail")],
    ["an account is removed", () => removeAccount(cfg, "gmail", "ca_fixture")],
  ])("reads again once %s, and counts it as a connection change", async (_name, change) => {
    await sharedConnectedInventory(cfg);
    const before = connectionChanges();
    await change();
    expect(connectionChanges()).toBeGreaterThan(before);
    fake.connected = { gmail: { connected: true, status: "ACTIVE" }, slack: { connected: false, status: "INITIATED" } };
    expect((await sharedConnectedInventory(cfg)).services).toHaveProperty("slack");
    expect(reads()).toBe(2);
  });

  it("marks when a connection was started, and not when one is removed", async () => {
    await removeService(cfg, "gmail");
    const before = connectionStartedAt();
    expect(before === null || before < Date.now()).toBe(true);
    later(1_000);
    await authorizeService(cfg, "slack");
    expect(connectionStartedAt()).toBe(Date.now());
    later(1_000);
    await removeAccount(cfg, "gmail", "ca_fixture");
    expect(connectionStartedAt()).toBe(Date.now() - 1_000);
  });

  it("reads again when a status check says other than it holds, and not when it says the same", async () => {
    await sharedConnectedInventory(cfg);
    await connectionStatus(cfg, ["gmail", "slack"]);
    await sharedConnectedInventory(cfg);
    expect(reads()).toBe(1);

    fake.connected = { gmail: { connected: true, status: "ACTIVE" }, slack: { connected: true, status: "ACTIVE" } };
    expect((await sharedConnectedInventory(cfg)).services).not.toHaveProperty("slack");
    await connectionStatus(cfg, ["slack"]);
    expect((await sharedConnectedInventory(cfg)).services).toMatchObject({ slack: { connected: true } });
    expect(reads()).toBe(2);

    fake.connected = { slack: { connected: true, status: "ACTIVE" } };
    await connectionStatus(cfg, ["gmail"]);
    expect((await sharedConnectedInventory(cfg)).services).not.toHaveProperty("gmail");
    expect(reads()).toBe(3);
  });

  it("does not keep a read that was running when a connection changed", async () => {
    const open = fake.hold();
    const arrival = fake.arrival();
    const running = sharedConnectedInventory(cfg);
    await arrival;
    open();
    await removeService(cfg, "gmail");
    await running;
    fake.connected = {};
    expect((await sharedConnectedInventory(cfg)).services).toEqual({});
    expect(reads()).toBe(2);
  });

  it("keeps neither an incomplete inventory nor a failed read", async () => {
    fake.inventoryComplete = false;
    expect(await sharedConnectedInventory(cfg)).toMatchObject({ complete: false });
    fake.inventoryComplete = true;
    expect(await sharedConnectedInventory(cfg)).toMatchObject({ complete: true });
    expect(reads()).toBe(2);

    later(21_000);
    fake.down = true;
    await expect(sharedConnectedInventory(cfg)).rejects.toThrow();
    fake.down = false;
    expect(await sharedConnectedInventory(cfg)).toMatchObject({ complete: true });
    expect(reads()).toBe(4);
  });

  it("keeps one installation's inventory from another's", async () => {
    await sharedConnectedInventory(cfg);
    cfg = fakeProjectConfig("b");
    await sharedConnectedInventory(cfg);
    expect(reads()).toBe(2);
  });
});
