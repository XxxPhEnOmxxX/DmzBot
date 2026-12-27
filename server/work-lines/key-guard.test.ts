import { describe, expect, it } from "vitest";

import { mentionsKey, seenValues } from "./key-guard.ts";

const TEXTS = [
  'order: "Lote São-7"', "Ring ana.reis@acme.example or +55 (11) 99999-1234 about it.",
  "See https://portal.acme.example/orders/9?tab=2 and www.depot.example.", "Invoice 004512887 of batch 12.",
];
const seen = seenValues(TEXTS, ["Lote São-7"]);
const refused = (text: string, known?: string) => mentionsKey(text, seen, known);

describe("a text that may leave a line", () => {
  it("is refused with the key, however it is written", () => {
    for (const text of ["Open Lote São-7 first.", "open lote sao 7", "file LOTE_SÃO_7.pdf", "Lote  São‑7"]) expect([text, refused(text)]).toEqual([text, true]);
    for (const text of ["Open the lot first.", "Lote São-77", "Lote São"]) expect([text, refused(text)]).toEqual([text, false]);
  });

  it("is refused with an address, a phone or a web address the session saw, whole or in part", () => {
    for (const text of ["Write to ANA.REIS@acme.example.", "Ring 11 99999-1234.", "Ring 5511999991234", "Ring +55 11 99999 1234", "Open https://portal.acme.example/", "Open http://portal.acme.example/new", "Look at depot.example"]) {
      expect([text, refused(text)]).toEqual([text, true]);
    }
    for (const text of ["Write to help@other.example.", "Open https://docs.other.example/", "Ring 11 98888-0000"]) expect([text, refused(text)]).toEqual([text, false]);
  });

  it("is refused with a number of six digits or more the session saw, and not with a shorter one", () => {
    expect([refused("Invoice 004512887"), refused("Invoice 004.512.887"), refused("Invoice 4512887"), refused("Batch 12"), refused("Wait 100000 ms")]).toEqual([true, true, true, false, false]);
  });

  it("may keep what the bot already had before the session", () => {
    expect(refused("Open https://portal.acme.example/ and check.", "The system is at https://portal.acme.example/.")).toBe(false);
    expect(refused("Open https://portal.acme.example/ for 004512887.", "The system is at https://portal.acme.example/.")).toBe(true);
  });

  it("numbers its steps also where the key is a small number", () => {
    const one = seenValues([], ["1"]);
    expect(mentionsKey("## Procedure\n1. Read it.\n  2) Save it.", one)).toBe(false);
    expect(mentionsKey("1. Read order 1.", one)).toBe(true);
  });

  it("is never refused for a key that is empty, and is for one made of signs alone", () => {
    expect(mentionsKey("anything", seenValues([], ["", "  "]))).toBe(false);
    expect(mentionsKey("the ★★ one", seenValues([], ["★★"]))).toBe(true);
  });
});
