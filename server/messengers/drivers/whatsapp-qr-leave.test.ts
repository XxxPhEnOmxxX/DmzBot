// The channel removed takes this server off the list of devices of the phone (U5b).
import { describe, expect, it, vi } from "vitest";

import { fixture, OURS } from "../testing/whatsapp-qr-fixture.ts";

const DEVICE = `${OURS.phone}:7@s.whatsapp.net`;
async function paired() {
  const f = await fixture();
  f.channels.delete("two");
  await f.ready();
  return { ...f, remove: () => { f.channels.delete("one"); return f.supervisor.disconnect("one"); } };
}

describe("a channel of WhatsApp that is removed", () => {
  it.each(["well", "closes"] as const)("leaves the phone, whether WhatsApp answers or ends the connection (%s)", async (how) => {
    const f = await paired();
    f.fake.letGo(how);
    expect(await f.remove()).toEqual({ stays: false });
    expect([f.fake.left, f.rows()]).toEqual([[DEVICE], 0]);
    await vi.waitFor(() => expect(f.fake.connected(), "nothing of it is left open").toBe(false), { timeout: 5000 });
  }, 60_000);

  it("leaves the phone from a channel turned off before", async () => {
    const f = await paired();
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    expect(f.fake.left, "off, it is still paired").toEqual([]);
    expect(await f.remove()).toEqual({ stays: false });
    expect(f.fake.left).toEqual([DEVICE]);
  }, 60_000);

  it("does not take in what was written to it meanwhile", async () => {
    const f = await paired(), ana = f.fake.person("5511900000002", "90000000000002");
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    await ana.write("tarde demais");
    expect(await f.remove()).toEqual({ stays: false });
    expect([f.received, f.fake.left]).toEqual([[], [DEVICE]]);
  }, 60_000);

  it("already taken off on the phone, has nothing left there", async () => {
    const f = await paired();
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    f.fake.refuseLogins(401);
    expect(await f.remove()).toEqual({ stays: false });
    expect([f.fake.left, f.rows()]).toEqual([[], 0]);
  }, 60_000);

  it.each(["silent", "refused"] as const)("may stay on the phone when WhatsApp does not let it go (%s), and is gone from here", async (how) => {
    const f = await paired();
    f.fake.letGo(how);
    expect(await f.remove()).toEqual({ stays: true });
    expect([f.fake.left, f.rows()]).toEqual([[], 0]);
  }, 60_000);

  it("may stay on the phone when there is no network, and is gone from here", async () => {
    const f = await paired();
    await f.fake.close();
    expect(await f.remove()).toEqual({ stays: true });
    expect(f.rows()).toBe(0);
  }, 60_000);
});
