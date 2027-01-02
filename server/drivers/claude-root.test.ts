// Claude Code refuses full access to root. The turn says why and what to do, in words the app translates
// (change 2027-01-01-03). The fake CLI refuses as the real one does, for the uid the test gives it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { CHAT_NOTICE } from "../chat-notices.ts";
import { useClaudeTurns } from "../testing/claude-driver-turns.ts";

describe("a Claude turn under a server that runs as root", () => {
  const fx = useClaudeTurns();
  const turn = async (uid: string, approvalMode: "full" | "ask", env: Record<string, string> = {}) => {
    const launches = join(fx.scratch, "launches");
    vi.stubEnv("FAKE_CLAUDE_UID", uid);
    vi.stubEnv("FAKE_CLAUDE_LAUNCHES", launches);
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    await fx.create();
    await fx.instance.adapter.sendTurn({ threadId: "t-root", text: "hi", approvalMode });
    const done = await fx.recorder.until((event) => event.type === "turn.completed", 15_000);
    return { done, launches: readFileSync(launches, "utf8").trim().split("\n").length };
  };
  const errors = () => fx.recorder.events.filter((event) => event.type === "runtime.error");

  it("fails once with the cause and what to do, under full access", async () => {
    const { done, launches } = await turn("0", "full");
    expect(done).toMatchObject({ ok: false });
    expect(errors()).toMatchObject([{ message: CHAT_NOTICE["chat.notice.claudeRootFullAccess"], text: { key: "chat.notice.claudeRootFullAccess" } }]);
    expect(launches).toBe(1);
  });

  it.each([
    ["the access level is Ask", "0", "ask", {}],
    ["the server runs as another user", "1000", "full", {}],
    ["the CLI itself accepts root in a sandbox it was told of", "0", "full", { IS_SANDBOX: "1" }],
  ] as const)("runs when %s", async (_name, uid, approvalMode, env) => {
    const { done } = await turn(uid, approvalMode, env);
    expect(done).toMatchObject({ ok: true });
    expect(errors()).toEqual([]);
  });
});
