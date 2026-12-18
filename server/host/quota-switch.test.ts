import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QuotaSwitchDeps } from "../quota-switch.ts";
import type { Message } from "../store.ts";

let captured: QuotaSwitchDeps | undefined;
vi.mock("../quota-switch.ts", () => ({ createQuotaSwitch: (deps: QuotaSwitchDeps) => { captured = deps; return {}; } }));

const { createQuotaSwitchHost } = await import("./quota-switch.ts");

const line = (id: string, name: string) => ({ id, role: "user", kind: "text", text: id, sender: { name } }) as unknown as Message;

describe("a message resent after a quota switch", () => {
  let start: ReturnType<typeof vi.fn>;
  let host: ReturnType<typeof createQuotaSwitchHost>;
  beforeEach(() => {
    start = vi.fn(async () => undefined);
    host = createQuotaSwitchHost({ startOrQueueDirectMessage: start, directRequestOwners: { get: () => undefined }, providerConfigs: () => ({}),
      registry: { instances: () => [], access: () => undefined } } as never);
  });

  it("is spent for the person who wrote it, not for whoever wrote last in the shared chat", async () => {
    host.noteTrigger("a1", { kind: "user", email: "a@x.test", label: "A" });
    host.noteTrigger("b1", { kind: "user", email: "b@x.test", label: "B" });
    await captured!.resend("bot", "thread", line("a1", "A"), undefined, {});
    expect(start.mock.calls[0]![6]).toEqual({ kind: "user", email: "a@x.test", label: "A" });
  });

  it("falls back to the sender's own name, never to another person's trigger", async () => {
    host.noteTrigger("b1", { kind: "user", email: "b@x.test", label: "B" });
    await captured!.resend("bot", "thread", line("a2", "A"), undefined, {});
    expect(start.mock.calls[0]![6]).toEqual({ kind: "user", label: "A" });
  });
});
