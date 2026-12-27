import { expect, it, vi } from "vitest";

import { messengerSendId } from "../messenger-lines.ts";
import type { QuotaSwitchDeps } from "../quota-switch.ts";
import { createQuotaSwitchHost, type QuotaSwitchHostDeps } from "./quota-switch.ts";

const made = vi.hoisted(() => ({ deps: undefined as unknown }));
vi.mock("../quota-switch.ts", () => ({ createQuotaSwitch: (deps: unknown) => { made.deps = deps; return {}; } }));

it("sends a messenger's line to the backup as the messenger's, and any other as a new one", async () => {
  const send = vi.fn(async (..._args: unknown[]) => ({}));
  createQuotaSwitchHost({ startOrQueueDirectMessage: send } as unknown as QuotaSwitchHostDeps);
  const far = messengerSendId("k".repeat(43)), { resend } = made.deps as QuotaSwitchDeps;
  for (const sendId of [far, "web-0123456789abcdef", undefined]) await resend("b", "t", { id: "m", text: "hi", ...(sendId ? { sendId } : {}) } as never, undefined, {});
  expect(send.mock.calls.map((call) => call[4])).toEqual([far, undefined, undefined]);
});
