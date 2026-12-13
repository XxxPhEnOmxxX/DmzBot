import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { deviceToken, ipPrefix, rememberDevice } from "./devices.ts";
import { activePerson, temporaryIdentity } from "./test-fixtures.ts";

let db: ReturnType<typeof temporaryIdentity>["db"];
let close: () => void;
beforeEach(() => { ({ db, close } = temporaryIdentity()); });
afterEach(() => close());

describe("devices", () => {
  it("is new once per person and browser, and keeps only the cookie's hash and an address prefix", () => {
    const person = activePerson(db, "member@example.test", "member");
    const token = deviceToken(undefined);
    expect(deviceToken(token)).toBe(token);
    expect(deviceToken("short")).not.toBe("short");
    const seen = () => rememberDevice(db, { personId: person.id, token, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0", origin: "203.0.113.7" });
    const first = seen();
    expect(first).toMatchObject({ isNew: true, platform: "Windows", ipPrefix: "203.0.113.0/24" });
    expect(seen()).toMatchObject({ id: first.id, isNew: false });
    expect(Object.values(db.prepare("SELECT * FROM devices").get()!)).not.toContain(token);
    expect(ipPrefix("2001:db8:1:2::/64")).toBe("2001:db8:1:2::/64");
    expect(ipPrefix("unknown")).toBeNull();
  });
});
