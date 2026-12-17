import { describe, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

describe("skills library config visibility", () => {
  it("returns the saved opt-in flag to the actual settings client", async () => {
    const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
    const api = async (method: string, body?: unknown) => {
      const response = await fixtureFetch(`${fixture.info.url}/api/config`, {
        method,
        headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }, fixture.auth!);
      return { status: response.status, body: await response.json() as { features: { skillsLibrary?: boolean } } };
    };
    try {
      expect((await api("GET")).body.features.skillsLibrary).toBe(false);
      const saved = await api("PATCH", { features: { skillsLibrary: true } });
      expect(saved.status).toBe(200);
      expect(saved.body.features.skillsLibrary).toBe(true);
      expect((await api("GET")).body.features.skillsLibrary).toBe(true);
      expect((await api("PATCH", { features: { skillsLibrary: false } })).body.features.skillsLibrary).toBe(false);
      console.info(JSON.stringify(fixture.info));
    } finally {
      await fixture.close();
    }
  });
});
