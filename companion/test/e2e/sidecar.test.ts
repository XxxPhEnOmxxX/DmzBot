// The real sidecar process, with a fake harness, driven by the reference phone.
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SessionClosed } from "../../src/e2e/session.ts";
import { attachmentByte } from "./fake-harness.ts";
import { events, http, json, pairDirect, startRig, waitFor, type Rig } from "./rig.ts";

const LONG = process.env.OMB_E2E_LONG === "1";
let rig: Rig;
let deviceToken = "";
let deviceId = "";

beforeAll(async () => {
  rig = await startRig();
}, 30_000);

afterAll(async () => {
  await rig?.stop();
});

const state = () => rig.control("GET", "/state");

describe("the sidecar's end-to-end connection", () => {
  it("pairs with the pairing token, then serves the new device in the same session", async () => {
    const before = await rig.control("POST", "/pairing");
    expect(before.e2e.descriptor).toEqual({ v: 1, k: expect.any(String) });
    await rig.control("DELETE", "/pairing");
    const paired = await pairDirect(rig);
    deviceToken = paired.token;
    deviceId = paired.id;
    expect((await http(paired.session, "GET", "/api/threads/t1/messages", { token: "omb_other" })).status).toBe(401);
    expect(json(await http(paired.session, "GET", "/api/health", { token: deviceToken }))).toEqual({ app: "openmausbot" });
    expect((await state()).devices).toEqual([expect.objectContaining({ id: deviceId, route: "wifi", routes: "any", e2eAt: expect.any(Number) })]);
    paired.session.shutdown();
  });

  it("carries a 4 MiB event, a 25 MiB upload and a Range read", async () => {
    const session = await rig.direct(await state(), deviceToken);
    const stream = events(session, deviceToken);
    const big = "x".repeat(4 * 1024 * 1024 - 1024);
    const id = rig.harness.emit({ type: "shot", blob: big });
    await waitFor(() => stream.seen.find((event) => event.id === id), 15_000);
    expect((stream.seen.find((event) => event.id === id)!.data as { blob: string }).blob.length).toBe(big.length);
    const upload = randomBytes(25 * 1024 * 1024);
    const stored = await http(session, "POST", "/api/files", { token: deviceToken, body: upload, headers: { "content-type": "application/octet-stream" } });
    expect(json(stored)).toEqual({ bytes: upload.length, sha256: createHash("sha256").update(upload).digest("hex") });
    const ranged = await http(session, "GET", "/api/attachments/voice.mp3", { token: deviceToken, headers: { range: "bytes=1000-1999" } });
    expect(ranged.status).toBe(206);
    expect(ranged.body.equals(Buffer.from(Array.from({ length: 1000 }, (_, index) => attachmentByte(1000 + index))))).toBe(true);
    stream.abort();
    session.shutdown();
  }, 60_000);

  it("is reached directly on /v1/e2e, labelled Wi-Fi, and the plain listener then refuses the device", async () => {
    const session = await rig.direct(await state(), deviceToken);
    expect((await http(session, "GET", "/api/health", { token: deviceToken })).status).toBe(200);
    expect((await state()).devices[0].route).toBe("wifi");
    const plain = await fetch(`http://127.0.0.1:${rig.companionPort}/api/threads/t1/messages`, { headers: { authorization: `Bearer ${deviceToken}` } });
    expect(plain.status).toBe(426);
    expect(await plain.json()).toEqual({ error: "update_app" });
    expect((await fetch(`http://127.0.0.1:${rig.companionPort}/api/health`, { headers: { authorization: `Bearer ${deviceToken}` } })).status).toBe(200);
    session.shutdown();
  });

  it("refuses another device's token inside a session", async () => {
    const pairing = await rig.control("POST", "/pairing");
    const other = await fetch(`http://127.0.0.1:${rig.companionPort}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ credential: pairing.token, deviceName: "Other" }),
    });
    const otherToken = ((await other.json()) as { token: string }).token;
    const session = await rig.direct(pairing, deviceToken);
    expect((await http(session, "GET", "/api/health", { token: otherToken })).status).toBe(401);
    session.shutdown();
  });

  it("re-pairs a phone in place: the old device and its sessions go, the count stays", async () => {
    const before = await pairDirect(rig);
    before.session.shutdown();
    const count = (await state()).devices.length;
    const oldSession = await rig.direct(await state(), before.token);
    const pairing = await rig.control("POST", "/pairing");
    const res = await fetch(`http://127.0.0.1:${rig.companionPort}/api/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ credential: pairing.token, deviceName: "Test Phone", replacesToken: before.token }),
    });
    expect(res.status).toBe(201);
    const after = (await res.json()) as { token: string; device: { id: string } };
    expect(await oldSession.closed).toBe(4001);
    const devices = (await state()).devices.map((device) => device.id);
    expect(devices).toHaveLength(count);
    expect(devices).toContain(after.device.id);
    expect(devices).not.toContain(before.id);
    expect((await fetch(`http://127.0.0.1:${rig.companionPort}/api/bots`, { headers: { authorization: `Bearer ${before.token}` } })).status).toBe(401);
    const fresh = await rig.direct(await state(), after.token);
    expect(json(await http(fresh, "GET", "/api/health", { token: after.token }))).toEqual({ app: "openmausbot" });
    fresh.shutdown();
  });

  it(`waits ${LONG ? 105 : 35} s for headers without a deadline of its own`, async () => {
    rig.harness.provideWaitMs = LONG ? 104_000 : 35_000;
    const session = await rig.direct(await state(), deviceToken);
    const reply = await http(session, "POST", "/api/bots/b1/secret-cards/c1/provide", { token: deviceToken, body: "{}", headers: { "content-type": "application/json" } });
    expect(json(reply)).toEqual({ provided: true });
    session.shutdown();
    rig.harness.provideWaitMs = 0;
  }, 120_000);

  it("tells a phone it is restricted to Wi-Fi and Tailscale inside its session", async () => {
    const current = await state();
    const direct = await rig.direct(current, deviceToken);
    const marker = rig.harness.emit({ n: "routes" });
    const heard = events(direct, deviceToken, marker - 1);
    await waitFor(() => heard.seen.some((event) => event.id === marker));
    await rig.control("PUT", `/devices/${deviceId}/routes`, { routes: "local" });
    const local = { v: 1, k: current.e2e.descriptor!.k, routes: "local" };
    await waitFor(() => heard.pushed.length === 1);
    expect(heard.pushed[0].data).toEqual(expect.objectContaining({ kind: "companion.endpoints", serverName: "Test Mac", e2e: local }));
    const endpoints = json(await http(direct, "GET", "/api/companion/endpoints", { token: deviceToken }));
    expect(endpoints.e2e).toEqual(local);
    expect(direct.state).toBe("open");
    heard.abort();
    direct.shutdown();
  });

  it("tells a removed phone so inside the encryption, then closes with 4001", async () => {
    const current = await state();
    const direct = await rig.direct(current, deviceToken);
    await rig.control("DELETE", `/devices/${deviceId}`);
    expect(await direct.closed).toBe(4001);
    expect(direct.removed).toBe(true);
    await expect(rig.direct(current, deviceToken)).rejects.toEqual(new SessionClosed(4001));
  });
});
