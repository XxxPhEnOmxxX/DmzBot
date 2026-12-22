import { describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { CalendarCall } from "../calendar-calls.ts";
import { createCallReaders } from "./call-readers.ts";

const call = (createdBy?: string): CalendarCall => ({ id: "c", name: "Call", description: "", botIds: ["a", "b"], schedule: { type: "once", at: 1 },
  durationMinutes: 30, attachments: [], ...(createdBy ? { createdBy } : {}), nextRunAt: 1, createdAt: 1, updatedAt: 1 });

describe("a call at its time", () => {
  const permissions = new Map<string, Set<Permission>>([["p_reader", new Set<Permission>(["server.manage"])]]);
  let read = ["a", "b"];
  const readers = createCallReaders({
    visibleFor: () => { throw new Error("unused"); },
    visibleTo: (viewer) => ({ reads: (id: string) => viewer.kind === "member" && viewer.person === "p_reader" && read.includes(id) }) as never,
    people: { byKey: () => null, permissionsOf: (key) => permissions.get(key) ?? null, canManageBots: () => false },
  });

  it("runs only while who answers for it is active, may use the calendar and reads every bot, as things are then", () => {
    expect(readers.mayRun(call("p_reader"))).toBe(true);
    read = ["a"];
    expect(readers.mayRun(call("p_reader")), "one bot was taken from them").toBe(false);
    read = ["a", "b"];
    permissions.set("p_reader", new Set());
    expect(readers.mayRun(call("p_reader")), "they lost the permission").toBe(false);
    permissions.delete("p_reader");
    expect(readers.mayRun(call("p_reader")), "they left").toBe(false);
  });

  it("does not run when nobody is recorded as answering for it, until someone who reads its bots saves it", () => {
    permissions.set("p_reader", new Set(["server.manage"]));
    expect(readers.mayRun(call())).toBe(false);
    expect(readers.mayRun(call("p_reader"))).toBe(true);
  });
});
