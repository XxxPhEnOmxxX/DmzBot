import { describe, expect, it } from "vitest";

import type { MessengerDriver } from "./driver.ts";
import { createRegistry, driverOf } from "./registry.ts";
import { PROFILES } from "./testing/profiles.ts";

const driver = (more: Partial<MessengerDriver> = {}): MessengerDriver => ({
  kind: "some-service", can: PROFILES.free, setup: [], identitySpace: () => "some-service", link: () => null, open: () => Promise.reject(new Error("not here")), ...more,
});

describe("the registry of connections", () => {
  it("finds a connection by its kind, and says when there is none", () => {
    const one = driver();
    expect(createRegistry([one]).driverOf("some-service")).toBe(one);
    expect(createRegistry([one]).driverOf("other")).toBeNull();
    expect(createRegistry([one]).kinds).toEqual(["some-service"]);
    expect(driverOf("simulated")?.kind).toBe("simulated");
    expect(driverOf("constructor")).toBeNull();
  });

  it("refuses one that leaves an ability undeclared, and names it", () => {
    const { sameIdOnRetry: _left, ...can } = PROFILES.free;
    expect(() => createRegistry([driver({ can: can as unknown as MessengerDriver["can"] })])).toThrow("The connection some-service does not declare sameIdOnRetry.");
  });

  it("refuses two of one kind, a kind that is not a plain name, and two fields of one name", () => {
    expect(() => createRegistry([driver(), driver()])).toThrow("two connections of the kind some-service");
    expect(() => createRegistry([driver({ kind: "Some Service" })])).toThrow("is not a kind");
    expect(() => createRegistry([driver({ setup: [{ name: "token", secret: true }, { name: "token", secret: false }] })])).toThrow("asks for token twice");
  });
});
