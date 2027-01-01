import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sessionTitle } from "./session-title.ts";

const at = Date.UTC(2027, 0, 1, 17, 57);
const ZONE = "America/Sao_Paulo";

describe("the title of a conversation opened from outside", () => {
  beforeEach(() => { vi.stubEnv("TZ", "UTC"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("tells the hour in the person's zone", () => {
    expect(sessionTitle("Pedidos", at, [], ZONE)).toBe("Pedidos · 2027-01-01 14:57");
  });

  it("tells the day of the person's zone where it differs from the server's", () => {
    expect(sessionTitle("Pedidos", Date.UTC(2027, 0, 1, 1, 30), [], ZONE)).toBe("Pedidos · 2026-12-31 22:30");
    expect(sessionTitle("Pedidos", Date.UTC(2027, 0, 1, 3, 0), [], ZONE)).toBe("Pedidos · 2027-01-01 00:00");
  });

  it("numbers those that would read the same", () => {
    expect(sessionTitle("Pedidos", at, ["Pedidos · 2027-01-01 14:57"], ZONE)).toBe("Pedidos · 2027-01-01 14:57 · 2");
  });

  it("keeps the server's hour with no zone, or one the runtime does not know", () => {
    for (const zone of [undefined, "", "Mars/Olympus"]) expect(sessionTitle("Pedidos", at, [], zone), String(zone)).toBe("Pedidos · 2027-01-01 17:57");
  });
});
