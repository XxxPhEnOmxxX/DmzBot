import { expect, it } from "vitest";

import type { LineOrigin } from "../work-lines/lines.ts";
import { createLineWrites } from "./line-writes.ts";

const writes = (origin: LineOrigin | null | "unread", subject = true) => createLineWrites({
  isSubject: () => subject,
  lines: { registry: () => (origin === "unread" ? null : { lineOfThread: () => (origin ? { origin } : null) }) as never },
});
const keys = (origin: LineOrigin | null | "unread", subject?: boolean) => { const one = writes(origin, subject); return [one.common("t")?.errorKey, one.bot("t")?.errorKey]; };

it("closes the group's memory to every line, and the bot's skills and instructions where a person from outside writes", () => {
  const COMMON = "serverError.line.commonMemory", BOT = "serverError.line.botChange";
  expect(keys("item")).toEqual([COMMON, undefined]);
  for (const origin of ["contact", "group", "unread"] as const) expect([origin, keys(origin)]).toEqual([origin, [COMMON, BOT]]);
  expect(keys(null)).toEqual([COMMON, undefined]);
  expect(keys("unread", false)).toEqual([undefined, undefined]);
});
