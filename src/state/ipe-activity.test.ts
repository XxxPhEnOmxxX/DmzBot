import { afterEach, expect, it, vi } from "vitest";
import type { RuntimeEvent } from "../../shared/runtime-events";
import { ipeStatus, noteIpe, resetIpe, interruptIpe, resumeIpe } from "./ipe-activity";

const bot = { id: "a", threadId: "t", tasks: [{threadId: "other"}] };
let seq = 0;
const send = (type: RuntimeEvent["type"], fields = {}, replay = false) => noteIpe({
  type, eventId: String(++seq), threadId: "t", turnId: "one", ...fields,
} as RuntimeEvent, replay);
const done = { ok: true, completionSucceeded: true };
afterEach(() => { resetIpe(); vi.useRealTimers(); });

it("Ipê orders simultaneous threads and drops a resolved permission immediately", () => {
  send("turn.started");
  expect(ipeStatus(bot).activity).toBe("thinking");
  send("turn.started", { threadId: "other" });
  send("turn.progress", { threadId: "other", activity: "reading" });
  expect(ipeStatus(bot).activity).toBe("working");
  send("request.opened", { requestId: "r", requestType: "permission" });
  expect(ipeStatus(bot).activity).toBe("permission");
  expect(ipeStatus({ ...bot, activity: "dead" }).activity).toBe("error");
  send("request.resolved", { requestId: "r", behavior: "allow" });
  expect(ipeStatus(bot).activity).toBe("working");
  send("turn.completed", { ...done, threadId: "other" });
  expect(ipeStatus(bot).activity).toBe("thinking");
});
it("Ipê never celebrates a stop, failure, replay, denial, unknown or stale terminal", () => {
  send("turn.completed", done);
  expect(ipeStatus(bot).activity).toBe("idle");
  send("turn.started");
  interruptIpe("t");
  send("turn.completed", done);
  expect(ipeStatus(bot).activity).toBe("interrupted");
  send("turn.started", { turnId: "two" });
  send("turn.completed", done);
  expect(ipeStatus(bot).activity).toBe("thinking");
  send("turn.completed", { turnId: "two", ok: false });
  expect(ipeStatus(bot).activity).toBe("error");
  for (const fields of [{ ok: true }, { ...done, denials: ["tool"] }, { ...done, stopReason: "interrupted" }]) {
    resetIpe();
    send("turn.started");
    send("turn.completed", fields);
    expect(ipeStatus(bot).activity).not.toBe("success");
  }
  resetIpe();
  send("turn.started", {}, true);
  send("turn.completed", done, true);
  expect(ipeStatus(bot).activity).not.toBe("success");
});
it("Ipê shares a single 1800ms celebration across mounts and clears it on workspace change", () => {
  vi.useFakeTimers();
  send("turn.started");
  send("turn.completed", done);
  const first = ipeStatus(bot);
  expect(first.activity).toBe("success");
  vi.advanceTimersByTime(1000);
  send("turn.completed", done);
  send("turn.started");
  expect(ipeStatus({ ...bot })).toEqual(first);
  vi.advanceTimersByTime(800);
  expect(ipeStatus(bot).activity).toBe("idle");
  send("turn.started", { turnId: "two" });
  send("turn.completed", { ...done, turnId: "two" });
  expect(ipeStatus(bot).activity).toBe("success");
  resetIpe();
  expect(ipeStatus(bot).activity).toBe("idle");
});
it("Ipê keeps showing work in another thread after one thread was stopped", () => {
  send("turn.started");
  send("turn.started", { threadId: "other" });
  send("turn.progress", { threadId: "other", activity: "reading" });
  interruptIpe("t");
  expect(ipeStatus(bot).activity).toBe("working");
  send("turn.completed", { ok: true, threadId: "other" });
  expect(ipeStatus(bot).activity).toBe("interrupted");
});
it("Ipê returns to work when the server refuses the stop", () => {
  send("turn.started");
  interruptIpe("t");
  send("turn.progress", { activity: "reading" });
  expect(ipeStatus(bot).activity).toBe("interrupted");
  resumeIpe("t");
  expect(ipeStatus(bot).activity).toBe("working");
  send("turn.completed", done);
  expect(ipeStatus(bot).activity).toBe("success");
  resumeIpe("t");
  expect(ipeStatus(bot).activity).toBe("success");
});
