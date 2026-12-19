import { describe, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";

const FISH_KEY = "fixture-fish-hearing-key-7731";

/** A server-mode server with an admin (providers.manage) and a member (without it), reading GET /api/config as each. */
async function withPeople(fishKey: string | null, run: (read: (who: "admin" | "member") => Promise<Record<string, unknown>>) => Promise<void>) {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    (config) => { if (fishKey) config.tts = { ...config.tts, fishKey }; }, { serverMode: true });
  const remote = { "x-forwarded-for": "198.51.100.19", "x-forwarded-proto": "https" };
  const cookies = {
    admin: seedFixturePerson(fixture.info.dataDir, fixture.info.url, { profile: "admin" }).cookie,
    member: seedFixturePerson(fixture.info.dataDir, fixture.info.url, { profile: "member" }).cookie,
  };
  try {
    await run(async (who) => {
      const response = await fixtureFetch(`${fixture.info.url}/api/config`, { headers: { ...remote, cookie: cookies[who] }, signal: AbortSignal.timeout(10_000) }, fixture.auth!);
      expect(response.status).toBe(200);
      return await response.json() as Record<string, unknown>;
    });
  } finally {
    await fixture.close();
  }
}

describe("hearing in the config the app reads", () => {
  it("is false for an admin and a member when no transcription key is saved", async () => {
    await withPeople(null, async (read) => {
      expect((await read("admin")).hearing).toBe(false);
      expect((await read("member")).hearing).toBe(false);
    });
  }, 40_000);

  it("is true for both with a key, and the member sees neither the key nor its provider", async () => {
    await withPeople(FISH_KEY, async (read) => {
      const admin = await read("admin");
      const member = await read("member");
      expect(admin.hearing).toBe(true);
      expect(member.hearing).toBe(true);
      expect(JSON.stringify(member)).not.toContain(FISH_KEY);
      expect(JSON.stringify(admin)).not.toContain(FISH_KEY);
      expect(JSON.stringify(member)).not.toContain("last4");
      expect(JSON.stringify(admin)).toContain("last4");
      expect(member.savedKeys).not.toHaveProperty("fishAudioKey.last4");
    });
  }, 40_000);
});
