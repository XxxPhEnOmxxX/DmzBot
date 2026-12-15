import { describe, expect, it } from "vitest";
import { remoteAccessPaths } from "./cloud-team-policy.ts";

describe("the remote-access paths", () => {
  it("are every way a new device or sign-in opens a session", () => {
    expect(remoteAccessPaths()).toEqual(expect.arrayContaining(["/api/auth/pair", "/api/pair", "/api/auth/pairing", "/api/auth/email/start", "/api/auth/email/verify"]));
  });
});
