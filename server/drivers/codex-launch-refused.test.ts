// A Codex process the bot's sandbox refuses to start ends the turn where the person reads it: with the refusal's words,
// never a turn that says nothing and never ends (change 2026-12-25-02).
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { BoxRequiredError, botBox } from "../bot-box/box.ts";
import { CredentialRefusedError, SandboxNeededError } from "../bot-box/brokered-spawn.ts";
import { useCodexTurns } from "../testing/codex-driver-turns.ts";

const REFUSALS = [
  ["the sandbox a declared provider needs is not running", () => new SandboxNeededError()],
  ["the required sandbox could not start", () => new BoxRequiredError("no-bwrap")],
  ["the process would hold a credential that is not the broker's", () => new CredentialRefusedError("environment", "ACME_API_KEY")],
] as const;

describe("a Codex launch the sandbox refuses", () => {
  const fx = useCodexTurns();
  const shown = () => fx.recorder.events.map((event) => event.type);

  it.each(REFUSALS)("ends the turn with the reason: %s", async (_name, refusal) => {
    await fx.create();
    vi.spyOn(botBox, "wrap").mockImplementation(() => { throw refusal(); });
    const { turnId } = await fx.instance.adapter.sendTurn({ threadId: "t-refused", text: "hi" });
    await fx.recorder.until((event) => event.type === "turn.completed", 5000);

    expect(shown()).toEqual(["turn.started", "runtime.error", "turn.completed"]);
    expect(fx.recorder.events[1]).toMatchObject({ turnId, message: refusal().message, setup: true });
    expect(fx.recorder.events[2]).toMatchObject({ turnId, ok: false, stopReason: "setup_required", unsent: true });
    // The conversation is free again: the next turn is admitted, not told one is already running.
    await expect(fx.instance.adapter.sendTurn({ threadId: "t-refused", text: "again" })).resolves.toMatchObject({ turnId: expect.any(String) });
  });

  it.each(REFUSALS)("ends it on a relaunch too: %s", async (_name, refusal) => {
    process.env.FAKE_CODEX_TRANSIENTS = "1";
    process.env.FAKE_CODEX_STATE = join(fx.scratch, "attempts");
    process.env.FAKE_CODEX_RETRY_SCALE = "0.001";
    await fx.create({ mode: "transient" });
    const real = botBox.wrap.bind(botBox);
    let launches = 0;
    vi.spyOn(botBox, "wrap").mockImplementation((request) => { if (++launches > 1) throw refusal(); return real(request); });
    await fx.instance.adapter.sendTurn({ threadId: "t-relaunch", text: "hi" });
    await fx.recorder.until((event) => event.type === "turn.completed", 15_000);

    expect(shown()).toContain("turn.retrying");
    expect(fx.recorder.events.filter((event) => event.type === "turn.started")).toHaveLength(1);
    expect(fx.recorder.events.filter((event) => event.type === "runtime.error").at(-1)).toMatchObject({ message: refusal().message });
    expect(fx.recorder.events.at(-1)).toMatchObject({ type: "turn.completed", ok: false, stopReason: "setup_required" });
  });
});
