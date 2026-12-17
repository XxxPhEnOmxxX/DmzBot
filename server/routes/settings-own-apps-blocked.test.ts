// Settings → Apps with each person's own apps closed on the server: the company's Gmail isn't used any more, and the
// answer says why rather than dropping it (2026-12-17-21).
import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { createSettingsApps, type SettingsAppsDeps } from "./settings-own-apps.ts";

const auth = { kind: "session", session: { identityPerson: "p1", userId: "u1", email: "ada@example.test" }, scopes: ["admin", "client"] } as unknown as RequestAuth;
const company = { gmail: { connected: true }, slack: { connected: true } };

const apps = (available: boolean, checking = false) => createSettingsApps({
  host: {
    team: { id: "in_x", name: "this server" },
    rules: { available: () => available, checking: () => checking },
    personApps: () => ["gmail"],
    ownAppsPossible: () => available,
    scopes: { scope: () => "team" },
    people: { appsAccess: () => null },
  },
  composio: { connectedServices: async () => ({}) },
} as unknown as SettingsAppsDeps);

describe("a person's app while the server can't hold personal connections", () => {
  it.each([[false, "sandbox"], [true, "checking"]] as const)("says why, in the listing too (checking: %s)", async (checking, blocked) => {
    const server = apps(false, checking);
    for (const listing of [false, true]) {
      const answer = await server.status(auth, company, listing);
      expect(answer.services.gmail).toMatchObject({ connected: false, own: true, blocked });
      expect(answer.services.slack).toEqual({ connected: true });
    }
  });

  it("says nothing of it once they can", async () => {
    const answer = await apps(true).status(auth, company);
    expect(answer.services.gmail).not.toHaveProperty("blocked");
  });
});
