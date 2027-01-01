// Spec 2026-12-27-97, section 2 and U2: an automation writes first only to a number its authorised source brought in the
// very events of the run that is calling.
import { describe, expect, it } from "vitest";

import type { Mandate } from "../../shared/mandate.ts";
import type { BatchEvent } from "../event-channels/batches.ts";
import { createMessengerSource } from "./messenger-source.ts";

const PHONE = "+55 (11) 98765-4321", ASKED = "5511987654321";
const event = (value: string | number, more: Partial<BatchEvent> = {}, field: object = {}): BatchEvent => ({ type: "ReportReady", at: null, outside: true, fields: [{ name: "phone", value, ...field }, { name: "other", value: "+5511911112222" }], ...more });
const authorised: Mandate = { classes: ["send-pay"], native: "refused", outside: "refuse", writeOutside: { to: "patients", reason: "they asked", source: { kind: "event", field: "phone" }, perDay: 15 } };

function setup(mandate: Mandate | undefined = authorised, answered: (run: string, tool: string) => readonly unknown[] = () => [], changed: (run: string, tool: string) => boolean = () => false) {
  const events = new Map<string, BatchEvent[]>([["run1", [event(PHONE)]], ["run2", [event("+5511900000001")]]]);
  const turns: Record<string, { id: string; channel: string }> = { g1: { id: "run1", channel: "ch" }, g2: { id: "run2", channel: "ch" }, gone: { id: "run9", channel: "ch" }, other: { id: "run1", channel: "another" } };
  const source = createMessengerSource({ mandate: (id) => (id === "ch" ? mandate : undefined), runOf: ({ generation }) => turns[generation] ?? null, events: (run) => events.get(run) ?? null, answered, changed });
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

  // The server never guesses a country: digits alone would let a local number pass for one of another country.
  const LOCAL = "27999990001", BRAZIL = "+5527999990001", AFRICA = "+27999990001";
  const declared: Mandate = { ...authorised, writeOutside: { ...authorised.writeOutside!, defaultCountry: "55" } };
  const brought = (mandate: Mandate, value: string | number) => { const one = setup(mandate); one.events.set("run1", [event(value)]); return one; };

  it("refuses a number brought without its country code, when the authorisation declares none", () => {
    for (const value of [LOCAL, Number(LOCAL), "(27) 99999-0001"]) for (const asked of [AFRICA, BRAZIL]) expect(brought(authorised, value).proves(asked), `${value} ${asked}`).toBe("no-country");
  });

  it("reads a number without a code as of the declared country, and proves that whole number alone", () => {
    for (const value of [LOCAL, Number(LOCAL), "(27) 99999-0001"]) {
      expect(brought(declared, value).proves(BRAZIL), String(value)).toBe("proven");
      expect(brought(declared, value).proves(AFRICA), String(value)).toBe("not-in-source");
    }
    // Never taken as already having a code.
    expect(brought(declared, "5527999990001").proves(BRAZIL)).toBe("not-in-source");
  });

  it("refuses a number that the declared country would take past 15 digits", () => {
    expect(brought(declared, "1234567890123").proves("+551234567890123")).toBe("proven");
    expect(brought(declared, "12345678901234").proves("+5512345678901")).toBe("invalid-number");
  });

  it("takes a number brought with its code as it came, whatever country is declared", () => {
    for (const mandate of [authorised, declared]) {
      expect(brought(mandate, AFRICA).proves(AFRICA)).toBe("proven");
      expect(brought(mandate, AFRICA).proves(BRAZIL)).toBe("not-in-source");
    }
  });

  it("proves by a connected app only what its tool brought to this run, by the same rule of numbers", () => {
    const app: Mandate = { ...authorised, writeOutside: { ...authorised.writeOutside!, source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" }, defaultCountry: "55" } };
    const one = setup(app, (run, tool) => (run === "run1" && tool === "GOOGLESHEETS_BATCH_GET" ? ["(11) 98765-4321"] : []));
    expect(one.proves()).toBe("proven");
    expect(one.proves("5511900000001")).toBe("not-in-source");
    expect(one.proves(ASKED, "g2")).toBe("not-in-source");
    expect(one.proves(ASKED, "chat")).toBe("no-run");
    expect(one.proves(ASKED, "other")).toBe("no-run");
    expect(setup({ ...app, writeOutside: { ...app.writeOutside!, defaultCountry: undefined } }, () => ["(11) 98765-4321"]).proves()).toBe("no-country");
  });

  it("says the bot changed the app, rather than that the number did not come", () => {
    const app: Mandate = { ...authorised, writeOutside: { ...authorised.writeOutside!, source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } } };
    const changed = (run: string, tool: string) => run === "run1" && tool === "GOOGLESHEETS_BATCH_GET";
    expect(setup(app, () => [], changed).proves()).toBe("app-changed");
    // A number read before the change still stands.
    expect(setup(app, () => [PHONE], changed).proves()).toBe("proven");
  });

  it("refuses a tool of an MCP server of their own, should one be saved", () => {
    for (const server of ["lab", undefined]) {
      const own: Mandate = { ...authorised, writeOutside: { ...authorised.writeOutside!, source: { kind: "tool", tool: "ready_reports", ...(server ? { server } : {}) } } };
      expect(setup(own, () => [PHONE]).proves(), String(server)).toBe("tool-source");
    }
  });
});
