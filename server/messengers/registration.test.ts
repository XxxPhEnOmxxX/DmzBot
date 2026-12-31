import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { openMessengers } from "./db.ts";
import type { MessengerConnection } from "./driver.ts";
import { createRegistration } from "./registration.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const PHONE = "+5511955550101";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-registration-")), store = openMessengers(dir);
  closes.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const now: { connection: Partial<MessengerConnection> | null } = { connection: { byPhone: (phone) => ({ id: phone, conversation: phone }) } };
  const recorded: string[] = [];
  const registration = createRegistration({ store, spaceOf: () => "one", connectionOf: () => now.connection as MessengerConnection | null, record: (by, channel) => { recorded.push(`${by} ${channel}`); } });
  const count = (table: string) => Number(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n);
  return { registration, now, recorded, count };
}

describe("registering a contact by phone", () => {
  it("writes them with their conversation and the mark, once, and says who did it in which channel", () => {
    const { registration, recorded, count } = fixture();
    expect(registration.known("c", PHONE)).toBe(false);
    registration.add("adm", "c", "Rui", PHONE);
    registration.add("adm", "c", "Rui", PHONE);
    expect([registration.known("c", PHONE), count("contacts"), count("conversations"), count("provisional")]).toEqual([true, 1, 1, 1]);
    expect(recorded).toEqual(["adm c"]);
  });

  it("says whether this channel takes a phone now: not while it is out, and not where it finds people itself", () => {
    const { registration, now, count } = fixture();
    expect(registration.reach("c")).toBe("ok");
    now.connection = { find: async () => null };
    expect(registration.reach("c")).toBe("no");
    expect(() => registration.add("adm", "c", "Rui", PHONE)).toThrow();
    now.connection = null;
    expect(registration.reach("c")).toBe("off");
    expect(count("contacts")).toBe(0);
  });
});
