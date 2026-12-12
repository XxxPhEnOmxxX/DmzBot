import { describe, expect, it, vi } from "vitest";

import { allowedScopes, createEmailSignIn, parseAllowList, signInEnabled } from "./account-signin.ts";

describe("the sign-in allow-list", () => {
  it("splits on commas, spaces and newlines and ignores case", () => {
    expect(parseAllowList(" Her@Example.test, @Agentada.test\nstaff@example.test ")).toEqual(["her@example.test", "@agentada.test", "staff@example.test"]);
    expect(parseAllowList(undefined)).toEqual([]);
  });

  it("maps addresses and @domains to scopes, and never matches a look-alike domain", () => {
    const list = { admins: ["her@example.test", "@agentada.test"], members: ["staff@example.test", "@partner.test"] };
    expect(allowedScopes("HER@example.test", list)).toEqual(["admin", "client"]);
    expect(allowedScopes("anyone@agentada.test", list)).toEqual(["admin", "client"]);
    expect(allowedScopes("staff@example.test", list)).toEqual(["client"]);
    expect(allowedScopes("x@partner.test", list)).toEqual(["client"]);
    expect(allowedScopes("x@evilagentada.test", list)).toBeNull();
    expect(allowedScopes("x@agentada.test.evil", list)).toBeNull();
    expect(allowedScopes("@agentada.test", list)).toBeNull();
    expect(allowedScopes("stranger@example.test", list)).toBeNull();
    expect(signInEnabled(list)).toBe(true);
    expect(signInEnabled({ admins: [], members: [] })).toBe(false);
  });
});

describe("without a mail server of its own", () => {
  it("is off whatever the allow-list says, answers that it is unavailable, and asks no account service", async () => {
    const asked = vi.spyOn(globalThis, "fetch");
    const signIn = createEmailSignIn({ allow: { admins: ["her@example.test"], members: [] }, env: {} });
    expect(signIn.enabled()).toBe(false);
    expect(await signIn.start("her@example.test")).toMatchObject({ ok: false, status: 502 });
    expect(await signIn.verify("her@example.test", "12345678")).toMatchObject({ ok: false, status: 502 });
    expect(asked).not.toHaveBeenCalled();
    asked.mockRestore();
  });
});
