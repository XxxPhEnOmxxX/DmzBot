import { describe, expect, it } from "vitest";

import type { MessageTemplate } from "./driver.ts";
import { createTemplateCatalog, FIELD_MAX_CHARS, markOf, refusalToOffer, rendered, saysHowToStop, viewOfTemplates } from "./templates.ts";

const template = (more: Partial<MessageTemplate> = {}): MessageTemplate =>
  ({ name: "order", language: "pt_BR", category: "utility", text: "Your order {{number}} is at {{place}}.", fields: ["number", "place"], usable: true, state: "APPROVED", ...more });

describe("the text of a template with its fields filled", () => {
  it("is the text with each value in its place, however often it is named", () => {
    expect(rendered(template(), { number: "12", place: "the gate" })).toBe("Your order 12 is at the gate.");
    expect(rendered(template({ text: "{{a}} and {{a}}", fields: ["a"] }), { a: "x" })).toBe("x and x");
    expect(rendered(template({ text: "Hello.", fields: [] }), {})).toBe("Hello.");
  });

  it("is put in once, so a value that looks like a field stays as written", () => {
    expect(rendered(template(), { number: "{{place}}", place: "$& $1" })).toBe("Your order {{place}} is at $& $1.");
  });

  it("is refused unless every field has one line, and only the fields it has are given", () => {
    const given = { number: "12", place: "x" };
    for (const values of [{ number: "12" }, { ...given, more: "x" }, { ...given, place: "" }, { ...given, place: "   " }, { ...given, place: "a\nb" }, { ...given, place: "a\rb" }, { ...given, place: "a\u2028b" }, { ...given, place: "a\tb" }]) {
      expect(rendered(template(), values), JSON.stringify(values)).toBeNull();
    }
    expect(rendered(template({ fields: ["toString"], text: "{{toString}}" }), { other: "x" })).toBeNull();
  });

  it("takes a field of two hundred characters, and not one more", () => {
    expect(FIELD_MAX_CHARS).toBe(200);
    expect(rendered(template(), { number: "1", place: "é".repeat(200) })).not.toBeNull();
    expect(rendered(template(), { number: "1", place: "🚚".repeat(200) })).not.toBeNull();
    expect(rendered(template(), { number: "1", place: "é".repeat(201) })).toBeNull();
  });
});

describe("whether a template may be turned on", () => {
  it("is only one the service approved and that is sent here", () => {
    expect(refusalToOffer(template(), { reminder: false })).toBeNull();
    expect(refusalToOffer(template({ usable: "state", state: "PAUSED" }), { reminder: false })).toBe("state");
    expect(refusalToOffer(template({ usable: "unsupported" }), { reminder: false })).toBe("unsupported");
  });

  it("as the reminder, is one with no field: nothing of what waits goes in it", () => {
    expect(refusalToOffer(template(), { reminder: true })).toBe("fields");
    expect(refusalToOffer(template({ text: "You have a message.", fields: [] }), { reminder: true })).toBeNull();
    expect(refusalToOffer(template({ usable: "state" }), { reminder: true })).toBe("state");
  });
});

describe("a text that says how to stop", () => {
  it("asks for a word the server itself takes as a stop", () => {
    for (const text of ["Responda PARAR para não receber mais.", "Envie “parar” para sair.", "Se não quiser mais, digite PARE.", "Reply STOP to stop getting these.", "To leave, send 'unsubscribe'.", "Text STOP.", "Olá.\nResponda parar."]) expect(saysHowToStop(text), text).toBe(true);
  });

  it("is not a text that only has the word in it", () => {
    for (const text of ["A máquina vai parar amanhã.", "Stop by the shop.", "Responda. Parar é outra coisa.", "Reply to us before the bus stop closes on the corner near the old square downtown, STOP", "Responda SAIR.", "Responda preparar.", "Depending on the context: stop.", "Please resend STOP.", ""]) expect(saysHowToStop(text), text).toBe(false);
  });
});

describe("the list of a channel's templates", () => {
  const HOUR = 3_600_000;
  const chosen = { name: "order", language: "pt_BR", mark: markOf("Your order {{number}} is at {{place}}."), category: "utility", reminder: false };
  const fixture = () => {
    const now = { at: 0, list: [template()], on: true, asked: 0 };
    const catalog = createTemplateCatalog({ connectionOf: () => now.on ? { templates: async () => { now.asked++; return now.list; } } : null, chosenOf: () => [chosen], now: () => now.at });
    return { now, catalog };
  };

  it("is asked of the service when it is read, and is at hand after", async () => {
    const { now, catalog } = fixture();
    expect(catalog.listed("c")).toBeNull();
    expect(await catalog.read("c")).toEqual(now.list);
    expect(catalog.listed("c")).toEqual(now.list);
    now.on = false;
    await expect(catalog.read("c")).rejects.toMatchObject({ code: "off" });
  });

  it("gives to use those turned on that are still as they were seen, asking again after an hour", async () => {
    const { now, catalog } = fixture();
    expect((await catalog.usableOn("c")).map(({ name, reminder }) => [name, reminder])).toEqual([["order", false]]);
    now.list = [template({ text: "Another text." })];
    now.at = HOUR - 1;
    expect(await catalog.usableOn("c")).toHaveLength(1);
    now.at = HOUR;
    expect(await catalog.usableOn("c")).toEqual([]);
    expect(now.asked).toBe(2);
    for (const list of [[template({ category: "marketing" })], [template({ usable: "state" })], []]) {
      now.list = list; now.at += HOUR;
      expect(await catalog.usableOn("c"), JSON.stringify(list)).toEqual([]);
    }
  });

  it("is what a connection without templates does not have", async () => {
    const catalog = createTemplateCatalog({ connectionOf: () => ({}), chosenOf: () => [] });
    expect(await catalog.read("c")).toEqual([]);
  });

  it("says of each whether it is on, was changed since, and says how to stop", () => {
    const list = [template(), template({ name: "stop", text: "Responda PARAR para sair.", fields: [] })];
    expect(viewOfTemplates(list, [chosen]).map(({ name, on, changed, saysStop, mark }) => [name, on, changed, saysStop, typeof mark])).toEqual([["order", true, false, false, "string"], ["stop", false, false, true, "string"]]);
    expect(viewOfTemplates([template({ text: "x" })], [chosen])[0]).toMatchObject({ on: false, changed: true });
  });
});
