import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { BotRecord } from "../store.ts";
import type { UsageRow } from "../usage-ledger.ts";
import { createTurnUsageBooking } from "./turn-usage-booking.ts";

const bot = { id: "b", name: "Ada", modelSelection: { instanceId: "claude", model: "m" } } as BotRecord;
function world(routine: { routineId: string; routineName: string; id: string } | null = null) {
  const booked: Array<[Omit<UsageRow, "at" | "costSource">, boolean]> = [], roomBooked = vi.fn();
  const booking = createTurnUsageBooking({
    store: { addTaskUsage: vi.fn(), patchTask: vi.fn(), bot: () => bot, taskByThread: () => ({ openedBy: { botId: "lead" } }) } as never,
    book: (row, reported) => booked.push([row, reported]), measures: { take: () => ({ effort: "low" }) }, routedModel: () => undefined, turnBot: () => undefined,
    driverKind: () => "claudeAgent", trigger: () => ({ kind: "user", email: "a@b.test" }), routineRun: () => routine as never, roomSelection: () => undefined, roomBooked,
  });
  return { booking, booked, roomBooked };
}

describe("booking turns", () => {
  it("marks a direct turn's row, with tokens or without", () => {
    const { booking, booked } = world(), turn = { bot, threadId: "t", cost: null, routineRun: null, internal: false };
    booking.bookDirectTurnUsage({ ...turn, tokens: { input: 5, output: 2, cachedInput: 1 } });
    booking.bookDirectTurnUsage(turn);
    booking.bookDirectTurnUsage({ ...turn, internal: true });
    expect(booked.map(([row, reported]) => [row.turn, row.input, row.cachedInput, row.trigger.kind, reported])).toEqual([[true, 5, 1, "user", true], [true, 0, undefined, "user", false], [true, 0, undefined, "bot", false]]);
    expect(booked[0]![0]).toMatchObject({ driverKind: "claudeAgent", effort: "low" });
    expect(booked[2]![0].trigger).toEqual({ kind: "bot", botId: "lead" });
  });

  it("marks a room turn's row and says the room was booked", () => {
    const { booking, booked, roomBooked } = world({ routineId: "r", routineName: "Daily", id: "run" });
    booking.bookRoomTurnUsage({ groupId: "g", speaker: { botId: "b", name: "Ada" }, threadId: "t", cost: 1 });
    expect(booked[0]![0]).toMatchObject({ turn: true, trigger: { kind: "routine", routineId: "r", label: "Daily", runId: "run" } });
    expect(roomBooked).toHaveBeenCalledWith("g");
  });

  it("is the only place that marks a row as a turn", () => {
    const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "server"], { encoding: "utf8" }).trim().split("\n")
      .filter((file) => file.endsWith(".ts") && !file.includes(".test.") && !file.includes("/testing/") && existsSync(file));
    const booking = "server/host/turn-usage-booking.ts";
    expect(files).toContain(booking);
    expect(readFileSync(booking, "utf8").match(/\bturn: true,/g)).toHaveLength(2);
    // The bookers of side calls, and whoever writes a ledger row by itself, never name the mark.
    const bookers = files.filter((file) => file !== booking && /\b(?:bookTurnUsage|appendUsage|onUsage|book: \()/.test(readFileSync(file, "utf8")));
    expect(bookers).toContain("server/index.ts");
    expect(bookers.filter((file) => /\bturn: true\b/.test(readFileSync(file, "utf8")))).toEqual([]);
  });
});
