import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { botFieldsNeedTrust, mayRunCommands, trustRefusal } from "./trust-fields.ts";

const person = (permissions: string[]) => ({
  kind: "session", via: "cookie", scopes: ["client"], session: { id: "s", scopes: ["client"] },
  principal: { personId: "p", profile: { id: "x", kind: "custom" }, permissions: new Set(permissions), credential: "browser" },
}) as unknown as RequestAuth;

describe("fields that need trust in a bot", () => {
  it("names the first one", () => {
    for (const field of ["computer", "cwd", "localVm", "cloudBackend", "vpsAlias", "autoStartVps", "acknowledgeLocalAuto"]) {
      expect(botFieldsNeedTrust({ name: "x", [field]: "y" })).toBe(field);
    }
    expect(botFieldsNeedTrust({ approvalMode: "full" })).toBe("approvalMode");
    expect(botFieldsNeedTrust({ approvalMode: "custom" })).toBe("approvalMode");
  });

  it("leaves look, model and the cautious approval levels open", () => {
    expect(botFieldsNeedTrust({ name: "x", color: "blue", modelSelection: {}, approvalMode: "ask" })).toBeNull();
    expect(botFieldsNeedTrust({ approvalMode: "auto" })).toBeNull();
  });
});

describe("who may say them", () => {
  it("a person without bots.trust is refused, flat or under settings", () => {
    expect(trustRefusal(person(["bots.manage"]), { cwd: "/x" })).toBe("cwd");
    expect(trustRefusal(person(["bots.manage"]), { settings: { approvalMode: "full" } })).toBe("approvalMode");
    expect(trustRefusal(person(["bots.manage", "bots.trust"]), { cwd: "/x" })).toBeNull();
  });

  it("a tool always allowed that was not before takes bots.trust; dropping one does not", () => {
    const manager = person(["bots.manage"]);
    expect(trustRefusal(manager, { alwaysAllow: ["Bash"] }, { alwaysAllow: [] })).toBe("alwaysAllow");
    expect(trustRefusal(manager, { alwaysAllow: ["Read", "Bash"] }, { alwaysAllow: ["Read"] })).toBe("alwaysAllow");
    expect(trustRefusal(manager, { settings: { alwaysAllow: ["Bash"] } })).toBe("alwaysAllow");
    expect(trustRefusal(manager, { alwaysAllow: ["Read"] }, { alwaysAllow: ["Read", "Bash"] })).toBeNull();
    expect(trustRefusal(manager, { alwaysAllow: [] })).toBeNull();
    expect(trustRefusal(person(["bots.manage", "bots.trust"]), { alwaysAllow: ["Bash"] })).toBeNull();
  });

  it("local mode asks nothing more", () => {
    const local = { kind: "session", via: "bearer", scopes: ["admin", "client"], session: { id: "s" } } as unknown as RequestAuth;
    expect(trustRefusal(local, { cwd: "/x" })).toBeNull();
    expect(mayRunCommands(local)).toBe(true);
    expect(mayRunCommands(person(["providers.manage"]))).toBe(false);
    expect(mayRunCommands(person(["bots.trust"]))).toBe(true);
  });
});
