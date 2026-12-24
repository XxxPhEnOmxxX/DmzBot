// Settings → Storage on a self-hosted server: the route answers with a report of the data folder, to whoever runs the server only.
import { expect, it, vi } from "vitest";

import { launchVerificationServer } from "../../scripts/control-dmz.ts";
import { fixtureFetch } from "../testing/fixture-fetch.ts";
import { seedFixturePerson } from "../testing/server-fixture.ts";

it("measures the data folder for the admin and refuses a member", async () => {
  const fixture = await launchVerificationServer();
  try {
    const { dataDir, url } = fixture.info;
    const api = async (method: string, path: string, as: { cookie: string } = fixture.auth!) => {
      const response = await fixtureFetch(`${url}${path}`, { method, headers: { "content-type": "application/json" } }, as);
      return { status: response.status, body: (await response.json()) as any };
    };
    const first = await api("GET", "/api/diagnostics/storage");
    expect(first.status).toBe(200);
    expect(first.body.storage).toMatchObject({ v: 1 });
    expect(first.body.now).toMatchObject({ totalBytes: expect.any(Number), freeBytes: expect.any(Number) });
    expect((await api("POST", "/api/diagnostics/storage/measure")).body).toMatchObject({ started: true });
    await vi.waitFor(async () => {
      const { storage } = (await api("GET", "/api/diagnostics/storage")).body;
      expect(storage.at).not.toBeNull();
      expect(storage.walkedBytes).toBeGreaterThan(0);
    }, { timeout: 60_000, interval: 500 });
    const member = seedFixturePerson(dataDir, url, { profile: "member" });
    expect((await api("GET", "/api/diagnostics/storage", member)).status).toBe(403);
    expect((await api("POST", "/api/diagnostics/storage/measure", member)).status).toBe(403);
  } finally {
    await fixture.close();
  }
}, 120_000);
