// A self-hosted server several people use without an email allow-list: a phone paired to chat only, or two admins named
// in Settings. Each other person's reactions are their own key, while the server's own person reacts as "user" wherever
// they are, so their earlier reactions stay theirs as people come and go. The chat names the others' lines.
import { describe, expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";

type Fixture = Awaited<ReturnType<typeof launchVerificationServer>>;

function client(fixture: Fixture) {
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: await response.json() as any };
  };
}

const sessionOf = async (api: ReturnType<typeof client>, headers: Record<string, string> = {}) =>
  (await api("GET", "/api/auth/session", undefined, headers)).body as { reactor?: string; speaker?: string };
const reactorOf = async (api: ReturnType<typeof client>, headers: Record<string, string> = {}) => (await sessionOf(api, headers)).reactor;
const speakerOf = async (api: ReturnType<typeof client>, headers: Record<string, string> = {}) => (await sessionOf(api, headers)).speaker;

describe("speaker labels on a self-hosted server without an email allow-list", () => {
  it("counts two admins named in Settings as two people, though neither has paired yet", async () => {
    const fixture = await launchVerificationServer(undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: false });
    const api = client(fixture);
    try {
      expect(await speakerOf(api)).toBeUndefined();
      expect((await api("PUT", "/api/config", { signIn: { admins: ["ada@example.test", "grace@example.test"] } }, { origin: fixture.info.url })).status).toBe(200);
      expect(await speakerOf(api)).toBe("loopback");
      expect(await reactorOf(api)).toBeUndefined();
    } finally {
      await fixture.close();
    }
  }, 90_000);
});
