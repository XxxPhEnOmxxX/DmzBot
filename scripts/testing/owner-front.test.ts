import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../control-dmz.ts";
import { openOwnerFront, type OwnerFront } from "./owner-front.ts";

// A browser opens a server-mode fixture through a front that hands requests over as `pnpm dev`'s proxy does. The
// server's rules are the same: the front only adds what the company's reverse proxy would.
describe("the owner's front to a server-mode fixture", () => {
  let fixture: VerificationServer;
  let front: OwnerFront;

  beforeAll(async () => {
    fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
    front = await openOwnerFront(fixture.info.url, fixture.auth!);
  }, 120_000);
  afterAll(async () => {
    await front?.close();
    await fixture?.close();
  });

  const asBrowser = (base: string, path: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, { ...init, headers: { origin: base, "sec-fetch-site": "same-origin", ...init.headers } });

  it("answers the page's requests as the owner, which the server alone refuses", async () => {
    expect((await asBrowser(fixture.info.url, "/api/bots")).status).not.toBe(200);
    expect((await asBrowser(front.url, "/api/bots")).status).toBe(200);
    const patched = await asBrowser(front.url, "/api/config", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: "en" }) });
    expect(patched.status).toBe(200);
  });

  it("leaves the server's cross-site refusal in force", async () => {
    const response = await asBrowser(front.url, "/api/config", { method: "PATCH", headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: "{}" });
    expect(response.status).toBe(403);
  });
});
