// Spec 2026-12-27-97, section 2 and U2: an automation writes first only to a number its authorised source brought in the
// very events of the run that is calling.
import { describe, expect, it } from "vitest";

import type { Mandate } from "../../shared/mandate.ts";
import type { BatchEvent } from "../event-channels/batches.ts";
import { createMessengerSource } from "./messenger-source.ts";

const PHONE = "+55 (11) 98765-4321", ASKED = "5511987654321";
const event = (value: string | number, more: Partial<BatchEvent> = {}, field: object = {}): BatchEvent => ({ type: "ReportReady", at: null, outside: true, fields: [{ name: "phone", value, ...field }, { name: "other", value: "+5511911112222" }], ...more });
const authorised: Mandate = { classes: ["send-pay"], native: "refused", outside: "refuse", writeOutside: { to: "patients", reason: "they asked", source: { kind: "event", field: "phone" }, perDay: 15 } };

function setup(mandate: Mandate | undefined = authorised) {
  const events = new Map<string, BatchEvent[]>([["run1", [event(PHONE)]], ["run2", [event("+5511900000001")]]]);
  const turns: Record<string, { id: string; channel: string }> = { g1: { id: "run1", channel: "ch" }, g2: { id: "run2", channel: "ch" }, gone: { id: "run9", channel: "ch" }, other: { id: "run1", channel: "another" } };
  const source = createMessengerSource({ mandate: (id) => (id === "ch" ? mandate : undefined), runOf: ({ generation }) => turns[generation] ?? null, events: (run) => events.get(run) ?? null });
  return { events, proves: (phone = ASKED, generation = "g1", automation = "ch") => source({ botId: "bot", threadId: "t", generation }, automation, phone) };
}

describe("the source a number must come from", () => {
  it("proves the number an outside event of this run brought, however it is punctuated", () => {
    expect(setup().proves()).toBe("proven");
    expect(setup().proves(PHONE)).toBe("proven");
  });

  it("refuses a number another run of the same bot brought", () => {
    expect(setup().proves("5511900000001", "g1")).toBe("not-in-source");
    expect(setup().proves("5511900000001", "g2")).toBe("proven");
  });

  it("refuses one digit off, a part of the number, and a number of another field", () => {
    for (const phone of ["5511987654322", "11987654321", "551198765432", "55119876543210", "5511911112222", "", "987"]) expect(setup().proves(phone), phone).toBe("not-in-source");
  });

  it("counts nothing a bot wrote, a value kept from before, or a field that only contains the number", () => {
    const one = setup();
    for (const bad of [event(PHONE, { outside: undefined }), event(PHONE, {}, { kept: true }), event(`call ${PHONE} today`), { type: "x", at: null, outside: true, fields: [{ name: "phone", omitted: "looks-personal" }] } as BatchEvent]) {
      one.events.set("run1", [bad]);
      expect(one.proves(), JSON.stringify(bad)).toBe("not-in-source");
    }
  });

  it("refuses without a run of this automation behind the turn", () => {
    for (const generation of ["chat", "gone", "other"]) expect(setup().proves(ASKED, generation), generation).toBe("no-run");
  });

  it("refuses with no authorisation, or with the class taken away", () => {
    const { writeOutside: _, ...without } = authorised;
    expect(setup(without).proves()).toBe("not-authorised");
    expect(setup({ ...authorised, classes: ["write"] }).proves()).toBe("not-authorised");
    expect(setup().proves(ASKED, "g1", "unknown")).toBe("not-authorised");
  });

  it("refuses a tool as the source, should one be saved", () => {
    expect(setup({ ...authorised, writeOutside: { ...authorised.writeOutside!, source: { kind: "tool", tool: "ready_reports" } } }).proves()).toBe("tool-source");
  });
});
