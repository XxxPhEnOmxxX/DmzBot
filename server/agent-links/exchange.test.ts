import { describe, expect, it } from "vitest";

import { exchangeOf, type ExchangeLine } from "./exchange.ts";

const request = (at: number, text: string, delivered = true): ExchangeLine => ({
  at, role: "bot", kind: "text", text, from: { botId: "buyer" }, roomRequest: { id: `r${at}`, phase: "request" }, ...(delivered ? { deliveredBack: true as const } : {}),
});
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
  const plain = (text: string) => text;

  it("pairs each request with the last text written for it, and nothing else of the conversation", () => {
    expect(exchangeOf(lines, plain)).toEqual([
      { at: 1, request: "@Keeper how many?", answer: "Seven." },
      { at: 5, request: "@Keeper and tomorrow?", answer: "Looking." },
    ]);
  });

  // A link paused or undone on the way, or an answer still being written, never reached who asked.
  it("shows no answer that did not reach who asked", () => {
    expect(exchangeOf([request(1, "one", false), said(2, "Never sent."), request(3, "two"), said(4, "Sent.")], plain)).toEqual([
      { at: 1, request: "one" },
      { at: 3, request: "two", answer: "Sent." },
    ]);
  });

  it("redacts both sides", () => {
    expect(exchangeOf(lines.slice(0, 4), (text) => text.replace(/Keeper|Seven/, "[x]"))).toEqual([{ at: 1, request: "@[x] how many?", answer: "[x]." }]);
  });

  it("leaves out text written before any request", () => {
    expect(exchangeOf([said(1, "Hello."), request(2, "one")], plain)).toEqual([{ at: 2, request: "one" }]);
  });
});
