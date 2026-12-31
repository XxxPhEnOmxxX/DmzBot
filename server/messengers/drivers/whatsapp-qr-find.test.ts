// Asking WhatsApp who has a phone (spec 2026-12-27-97, section 3), on the real connection.
import { describe, expect, it, vi } from "vitest";

import { fixture, OURS } from "../testing/whatsapp-qr-fixture.ts";

const PHONE = "+55 11 98888-0001", DIGITS = "5511988880001", LID = "70000000000001";
const usync = (f: Awaited<ReturnType<typeof fixture>>) => f.fake.asked.filter(({ attrs }) => attrs.xmlns === "usync").length;

async function ready(settings: Record<string, string> = {}, more: Parameters<typeof fixture>[0] = {}) {
  const f = await fixture(more);
  Object.assign(f.channels.get("one")!.settings, settings);
  await f.ready();
  f.fake.tells(DIGITS, LID);
  return { ...f, find: (phone = PHONE) => f.supervisor.connectionOf("one")!.find!(phone) };
}

/** Everything the channel keeps, opened: sealed, the bytes of the database would not show it. */
function kept({ store }: Awaited<ReturnType<typeof fixture>>): string {
  const sealed = (sql: string) => store.db.prepare(sql).all() as { channel: string; name: string; sealed: Uint8Array | null }[];
  return [
    ["session", sealed("SELECT channel, ref AS name, sealed FROM sessions"), ({ channel, name }: { channel: string; name: string }) => JSON.stringify([channel, name])] as const,
    ["account", sealed("SELECT channel, '' AS name, sealed FROM accounts"), ({ channel }: { channel: string }) => channel] as const,
  ].flatMap(([domain, rows, bound]) => rows.map((row) => (row.sealed ? store.open(domain, bound(row), row.sealed)!.toString("latin1") : ""))).join("\n");
}

describe("who has a phone at WhatsApp", () => {
  it("is told by the hidden id and the conversation, or nobody, with the phone written down nowhere", async () => {
    const said = (["log", "info", "warn", "error"] as const).map((level) => vi.spyOn(console, level));
    const f = await ready();
    expect(await f.find()).toEqual({ id: LID, conversation: `${f.supervisor.connectionOf("one") && "90000000000001"}/${LID}` });
    expect(await f.find("+55 11 97777-0002")).toBeNull();
    const everything = kept(f);
    expect(everything, "what is read is what is kept").toContain(OURS.phone);
    for (const digits of [DIGITS, "5511977770002"]) {
      expect(everything).not.toContain(digits);
      for (const one of said) expect(JSON.stringify(one.mock.calls)).not.toContain(digits);
    }
  }, 60_000);

  it.each(["broken", "silent"] as const)("is an error, and not nobody, when WhatsApp %s on the question", async (how) => {
    const f = await ready({}, { ackMs: 500 });
    f.fake.breakLookup(how);
    await expect(f.find()).rejects.toThrow("WhatsApp did not say who has that phone.");
  }, 60_000);

  it("is not asked past the day's limit of people sought out", async () => {
    const f = await ready({ newPerDay: "1", warmDays: "1" });
    expect(await f.find()).not.toBeNull();
    const before = usync(f);
    await expect(f.find("+55 11 97777-0002")).rejects.toThrow("WhatsApp cannot be asked now.");
    expect(usync(f)).toBe(before);
  }, 60_000);

  it("starts the conversation it gave, though the question filled the day", async () => {
    const f = await ready({ newPerDay: "1", warmDays: "1", waitSeconds: "0" });
    f.fake.person(DIGITS, LID);
    const found = (await f.find())!;
    expect(await f.supervisor.connectionOf("one")!.send({ conversation: found.conversation, id: "row-1-0", reply: false, text: "oi" })).toMatchObject({ is: "sent" });
    expect(f.fake.sent.map(({ text }) => text)).toEqual(["oi"]);
  }, 60_000);
});
