import { describe, expect, it } from "vitest";

import { capRoomWindow, cutRoomLine, ROOM_LINE_MAX_BYTES, ROOM_WINDOW_MAX_BYTES } from "./room-window-cap.ts";

const bytes = (text: string) => Buffer.byteLength(text, "utf8");
const line = (id: string, size: number, fill = "x") => ({ id, text: `${id}: ${fill.repeat(size)}` });

describe("cutRoomLine", () => {
  it("leaves a line within the cap as it is", () => {
    const text = "y".repeat(ROOM_LINE_MAX_BYTES);
    expect(cutRoomLine(text)).toBe(text);
  });

  it("keeps the start of a longer line, within the cap, and says it was cut", () => {
    const text = `Oscar: ${"a".repeat(20_000)}`;
    const cut = cutRoomLine(text);
    expect(bytes(cut)).toBeLessThanOrEqual(ROOM_LINE_MAX_BYTES);
    expect(text.startsWith(cut.slice(0, cut.indexOf("\n[")))).toBe(true);
    expect(cut).toMatch(/\n\[Message cut: only its first part is shown; the whole message is 20007 bytes\.\]$/);
    expect(cutRoomLine(text)).toBe(cut);
  });

  it("counts bytes, not characters, and never cuts a character in half", () => {
    for (const fill of ["é", "€", "😀"]) {
      const text = fill.repeat(10_000);
      const cut = cutRoomLine(text);
      expect(bytes(cut)).toBeLessThanOrEqual(ROOM_LINE_MAX_BYTES);
      expect(cut).not.toContain("\uFFFD");
      const kept = cut.slice(0, cut.indexOf("\n[Message cut"));
      expect(kept.length).toBeGreaterThan(0);
      expect([...kept].every((character) => character === fill)).toBe(true);
    }
    // 4,000 two-byte characters fit by bytes, but not 5,000.
    expect(cutRoomLine("é".repeat(4_000))).toBe("é".repeat(4_000));
    expect(cutRoomLine("é".repeat(5_000))).not.toBe("é".repeat(5_000));
  });
});

describe("capRoomWindow", () => {
  it("changes nothing when every line and the whole window are within the caps", () => {
    const lines = Array.from({ length: 30 }, (_, n) => line(`m${n}`, 1_000));
    expect(capRoomWindow(lines, new Set(["m29"]))).toStrictEqual({ text: lines.map((l) => l.text).join("\n"), lines });
  });

  it("cuts a long line that did not start the turn, and keeps its whole text beside it", () => {
    const big = line("big", 40_000);
    const lines = [line("a", 10), big, line("b", 10)];
    const capped = capRoomWindow(lines, new Set(["b"]));
    const shown = capped.lines[1]!;
    expect(shown.id).toBe("big");
    expect(shown.text).toBe(cutRoomLine(big.text));
    expect(shown.uncut).toBe(big.text);
    expect(capped.lines[0]).toStrictEqual(lines[0]);
    expect(capped.text).toBe(capped.lines.map((l) => l.text).join("\n"));
  });

  it("never cuts a line that started the turn", () => {
    const lines = [line("a", 10), line("turn", 20_000)];
    expect(capRoomWindow(lines, new Set(["turn"])).lines[1]).toStrictEqual(lines[1]);
  });

  it("drops the oldest lines past the window cap and says how many, first", () => {
    const lines = Array.from({ length: 30 }, (_, n) => line(`m${n}`, 4_000));
    const capped = capRoomWindow(lines, new Set(["m29"]));
    expect(bytes(capped.text)).toBeLessThanOrEqual(ROOM_WINDOW_MAX_BYTES);
    const kept = capped.lines.map((l) => l.id);
    const dropped = 30 - kept.length;
    expect(kept).toEqual(lines.slice(dropped).map((l) => l.id));
    expect(dropped).toBeGreaterThan(0);
    expect(capped.text.startsWith(`[${dropped} earlier messages omitted.]\n${lines[dropped]!.text}\n`)).toBe(true);
  });

  it("says one message in the singular", () => {
    const lines = [line("a", 8_000), ...Array.from({ length: 6 }, (_, n) => line(`m${n}`, 7_000))];
    const capped = capRoomWindow(lines, new Set(["m5"]));
    expect(capped.text.startsWith("[1 earlier message omitted.]\nm0: ")).toBe(true);
  });

  it("keeps the line that started the turn even when it alone is past the window cap", () => {
    const lines = [line("a", 100), line("b", 100), line("turn", 60_000)];
    const capped = capRoomWindow(lines, new Set(["turn"]));
    expect(capped.lines.at(-1)).toStrictEqual(lines[2]);
    expect(capped.text.endsWith(lines[2]!.text)).toBe(true);
  });

  it("decides where the window starts by the cut size of every line, so the turn's own line never moves it", () => {
    const older = Array.from({ length: 8 }, (_, n) => line(`m${n}`, 7_000));
    const lines = [...older, line("big", 40_000), line("next", 10)];
    // The same window read on two turns: once with the long line starting the turn, once after it.
    const asTurn = capRoomWindow(lines.slice(0, -1), new Set(["big"]));
    const after = capRoomWindow(lines, new Set(["next"]));
    expect(asTurn.lines[0]!.id).toBe(after.lines[0]!.id);
    expect(asTurn.lines.at(-1)!.text).toBe(lines[8]!.text);
    expect(after.lines.at(-2)!.text).toBe(cutRoomLine(lines[8]!.text));
  });

  it("keeps an older line that started the turn, and says how many lines it skips between", () => {
    const lines = [line("person", 100), ...Array.from({ length: 10 }, (_, n) => line(`bot${n}`, 7_000))];
    const capped = capRoomWindow(lines, new Set(["person", "bot9"]));
    const ids = capped.lines.map((l) => l.id);
    expect(ids[0]).toBe("person");
    const skipped = 11 - ids.length;
    expect(skipped).toBeGreaterThan(0);
    expect(ids.slice(1)).toEqual(lines.slice(1 + skipped).map((l) => l.id));
    expect(capped.text.startsWith(`${lines[0]!.text}\n[${skipped} messages omitted.]\n${lines[1 + skipped]!.text}\n`)).toBe(true);
  });

  it("is empty for no lines", () => {
    expect(capRoomWindow([], new Set())).toStrictEqual({ text: "", lines: [] });
  });
});
