// On a server several people use, each person's script key answers /api/auth/session with that person's own reactor and
// speaker key, which the chat uses to name their lines for the others. (A person's browser session is answered by
// routes/identity-me.ts without them; the local owner's "loopback" speaker left with local mode.)
import { describe, expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";

type Fixture = Awaited<ReturnType<typeof launchVerificationServer>>;

/** A person's script key, the one session a server-mode person has that the server answers with their labels. */
const sessionOf = async (fixture: Fixture, token: string) => {
  const response = await fetch(`${fixture.info.url}/api/auth/session`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  return { status: response.status, ...(await response.json() as { reactor?: string; speaker?: string }) };
};

describe("speaker labels on a self-hosted server without an email allow-list", () => {
  it("gives each person's script key its own reactor and speaker, never the one a person at the server's own computer had", async () => {
    const fixture = await launchVerificationServer();
    try {
      const ada = seedFixturePerson(fixture.info.dataDir, fixture.info.url, { profile: "admin" });
      const grace = seedFixturePerson(fixture.info.dataDir, fixture.info.url, { profile: "member" });
      const seen = [await sessionOf(fixture, fixture.auth!.token), await sessionOf(fixture, ada.token), await sessionOf(fixture, grace.token)];
      for (const one of seen) {
        expect(one.status).toBe(200);
        expect(one.speaker).toMatch(/^p_/);
        expect(one.reactor).toBe(one.speaker);
      }
      expect(new Set(seen.map((one) => one.speaker)).size, "each person is their own key").toBe(3);
    } finally {
      await fixture.close();
    }
  }, 90_000);
});
