// A person's own picture on the real server in server mode: they set it, read it back and remove it; nobody else is
// given its address, and the attachment clear leaves it while it is in use.
import { existsSync, utimesSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer } from "../../scripts/control-dmz.ts";
import { proxyHeaders } from "../testing/fixture-fetch.ts";
import { seedIdentity } from "../testing/server-fixture.ts";

type Fixture = Awaited<ReturnType<typeof launchVerificationServer>>;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe("a person's picture on a server", () => {
  let fixture: Fixture;
  let ana: string, bia: string, admin: string;
  let picture = "";
  let spare = "";

  // As the company's reverse proxy hands a request over; `fetch` drops the Host header, so node:http sends it.
  const call = (method: string, path: string, cookie: string, bytes: Buffer | undefined, type: string) => new Promise<{ status: number; body: Record<string, any> }>((resolve, reject) => {
    const req = request(new URL(path, fixture.info.url), {
      method,
      headers: { ...proxyHeaders({ cookie }), ...(bytes ? { "content-type": type, "content-length": String(bytes.length) } : {}) },
    }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => { let body = {}; try { body = JSON.parse(text); } catch { /* no body */ } resolve({ status: res.statusCode ?? 0, body }); });
    });
    req.on("error", reject);
    req.end(bytes);
  });
  const send = (method: string, path: string, cookie: string, body?: unknown) =>
    call(method, path, cookie, body === undefined ? undefined : Buffer.from(JSON.stringify(body)), "application/json");
  const upload = async (cookie: string) => {
    const res = await call("POST", "/api/attachments", cookie, PNG, "image/png");
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return (res.body.path as string).replaceAll("\\", "/").split("/").pop()!;
  };

  beforeAll(async () => {
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
    [ana, bia, admin] = seedIdentity({ dataDir: fixture.info.dataDir, people: [
      { permissions: [], profileName: "Picture Ana", email: "picture-ana@example.test" },
      { permissions: [], profileName: "Picture Bia", email: "picture-bia@example.test" },
      { permissions: ["server.manage"], profileName: "Picture admin", email: "picture-admin@example.test" },
    ] }).map((person) => person.cookie) as [string, string, string];
    picture = await upload(ana);
    spare = await upload(ana);
  }, 120_000);
  afterAll(async () => { await fixture?.close(); });

  it("lets a person with no permission set their picture and read it back", async () => {
    const url = `/api/attachments/${picture}`;
    const saved = await send("PUT", "/api/me", ana, { avatarUrl: url });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.avatarUrl).toBe(url);
    expect((await send("GET", "/api/me", ana)).body.avatarUrl).toBe(url);
    expect((await send("GET", "/api/config", ana)).body.profile.avatarUrl).toBe(url);
  });

  it("gives its address to nobody else", async () => {
    for (const cookie of [bia, admin]) {
      for (const path of ["/api/me", "/api/config", "/api/bots"]) expect(JSON.stringify((await send("GET", path, cookie)).body), path).not.toContain(picture);
    }
  });

  it("takes a stored picture alone, and neither name nor address", async () => {
    for (const body of [{ avatarUrl: "https://example.test/a.png" }, { avatarUrl: "/api/attachments/../secret.png" }, { name: "Other" }, { email: "other@example.test" }, {}]) {
      expect((await send("PUT", "/api/me", ana, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await send("GET", "/api/me", ana)).body.avatarUrl).toBe(`/api/attachments/${picture}`);
  });

  it("keeps a picture in use when attachments are cleared", async () => {
    const stored = (name: string) => join(fixture.info.dataDir, "attachments", name);
    const old = new Date(Date.now() - 60 * 60 * 1000);
    for (const name of [picture, spare]) utimesSync(stored(name), old, old);
    expect((await send("POST", "/api/attachment-storage", admin, {})).status).toBe(200);
    expect(existsSync(stored(spare))).toBe(false);
    expect(existsSync(stored(picture))).toBe(true);
  });

  it("removes the picture", async () => {
    expect((await send("PUT", "/api/me", ana, { avatarUrl: "" })).status).toBe(200);
    expect((await send("GET", "/api/me", ana)).body.avatarUrl).toBeUndefined();
    expect((await send("GET", "/api/config", ana)).body.profile.avatarUrl).toBeUndefined();
  });
});
