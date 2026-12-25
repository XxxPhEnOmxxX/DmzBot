// A Claude process the bot's sandbox refuses to start is told to the person in the refusal's own words, never "the
// Claude Agent SDK did not start the CLI" and never a turn that goes quiet (change 2026-12-25-03).
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BoxRequiredError, botBox } from "../bot-box/box.ts";
import { CredentialRefusedError, SandboxNeededError } from "../bot-box/brokered-spawn.ts";
import { useClaudeTurns } from "../testing/claude-driver-turns.ts";

const REFUSALS = [
  ["the sandbox a declared provider needs is not running", () => new SandboxNeededError()],
  ["the required sandbox could not start", () => new BoxRequiredError("no-bwrap")],
  ["the process would hold a credential that is not the broker's", () => new CredentialRefusedError("environment", "ACME_API_KEY")],
] as const;

describe("a Claude launch the sandbox refuses", () => {
  const fx = useClaudeTurns();
  afterEach(() => { vi.restoreAllMocks(); });

  it.each(REFUSALS)("is refused in the refusal's words, leaving the conversation free: %s", async (_name, refusal) => {
    await fx.create();
    const wrap = vi.spyOn(botBox, "wrap").mockImplementation(() => { throw refusal(); });
    await expect(fx.instance.adapter.sendTurn({ threadId: "t-refused", text: "hi" })).rejects.toThrow(refusal().message);
    expect(wrap).toHaveBeenCalled();
    // Refused again for the same reason, not told a turn is already running.
    await expect(fx.instance.adapter.sendTurn({ threadId: "t-refused", text: "again" })).rejects.toThrow(refusal().message);
  });

  it.each(REFUSALS)("is told in a background call: %s", async (_name, refusal) => {
    await fx.create();
    vi.spyOn(botBox, "wrap").mockImplementation(() => { throw refusal(); });
    await expect(fx.instance.generateText!("remember")).rejects.toThrow(refusal().message);
  });

  it.each(REFUSALS)("ends a relaunch with them: %s", async (_name, refusal) => {
    process.env.FAKE_CLAUDE_TRANSIENTS = "1";
    process.env.FAKE_CLAUDE_STATE = join(fx.scratch, "attempts");
    process.env.FAKE_CLAUDE_RETRY_SCALE = "0.001";
    await fx.create("transient");
    const real = botBox.wrap.bind(botBox);
    let refused = 0;
    vi.spyOn(botBox, "wrap").mockImplementation((request) => {
      if (!fx.recorder.events.some((event) => event.type === "turn.retrying")) return real(request);
      refused += 1;
      throw refusal();
    });
    await fx.instance.adapter.sendTurn({ threadId: "t-relaunch", text: "hi" });
    await fx.recorder.until((event) => event.type === "turn.completed", 15_000);

    expect(refused).toBeGreaterThan(0);
    expect(fx.recorder.events.filter((event) => event.type === "runtime.error").at(-1)).toMatchObject({ message: refusal().message });
    expect(fx.recorder.events.at(-1)).toMatchObject({ type: "turn.completed", ok: false });
  });
});
