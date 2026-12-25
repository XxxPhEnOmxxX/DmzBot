import { describe, expect, it } from "vitest";

import { exchangeOf, type ExchangeLine } from "./exchange.ts";

const request = (at: number, text: string): ExchangeLine => ({ at, role: "bot", kind: "text", text, from: { botId: "buyer" }, roomRequest: { id: `r${at}`, phase: "request" } });
const said = (at: number, text: string): ExchangeLine => ({ at, role: "bot", kind: "text", text });

describe("what was asked and answered over a link", () => {
  const lines: ExchangeLine[] = [
    request(1, "@Keeper how many?"),
    said(2, "Let me count."),
    { at: 3, role: "bot", kind: "activity", text: "Refused: what comes through a link cannot do this" },
    said(4, "Seven."),
    request(5, "@Keeper and tomorrow?"),
    said(6, "Looking."),
  ];

  it("pairs each request with the last text written for it, and nothing else of the conversation", () => {
    expect(exchangeOf(lines, { busy: false, redact: (text) => text })).toEqual([
      { at: 1, request: "@Keeper how many?", answer: "Seven." },
      { at: 5, request: "@Keeper and tomorrow?", answer: "Looking." },
    ]);
  });

  it("holds back the last answer while it is still being written", () => {
    expect(exchangeOf(lines, { busy: true, redact: (text) => text }).at(-1)).toEqual({ at: 5, request: "@Keeper and tomorrow?" });
  });

  it("redacts both sides", () => {
    expect(exchangeOf(lines.slice(0, 4), { busy: false, redact: (text) => text.replace(/Keeper|Seven/, "[x]") })).toEqual([{ at: 1, request: "@[x] how many?", answer: "[x]." }]);
  });

  it("leaves out text written before any request", () => {
    expect(exchangeOf([said(1, "Hello."), request(2, "one")], { busy: false, redact: (text) => text })).toEqual([{ at: 2, request: "one" }]);
  });
});
