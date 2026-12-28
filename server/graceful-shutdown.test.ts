import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { closeEach, createGracefulShutdown } from "./graceful-shutdown.ts";

describe("createGracefulShutdown", () => {
  it("waits for capability and provider cleanup and only starts once", async () => {
    let finishCapabilities!: () => void;
    let finishProviders!: () => void;
    const capabilities = new Promise<void>((resolve) => { finishCapabilities = resolve; });
    const providers = new Promise<void>((resolve) => { finishProviders = resolve; });
    const capabilityCleanup = vi.fn(() => capabilities);
    const providerCleanup = vi.fn(() => providers);
    const exit = vi.fn();
    const shutdown = createGracefulShutdown({
      cleanup: [capabilityCleanup, providerCleanup],
      exit,
      timeoutMs: 5_000,
    });

    shutdown();
    shutdown();
    await Promise.resolve();
    expect(capabilityCleanup).toHaveBeenCalledOnce();
    expect(providerCleanup).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();

    finishCapabilities();
    await Promise.resolve();
    expect(exit).not.toHaveBeenCalled();
    finishProviders();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
  });

  it("uses the deadline when cleanup is wedged", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      const shutdown = createGracefulShutdown({
        cleanup: [() => new Promise<void>(() => {})],
        exit,
        timeoutMs: 50,
      });
      shutdown();
      await vi.advanceTimersByTimeAsync(49);
      expect(exit).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(exit).toHaveBeenCalledWith(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

it("closes the rest when one does not close, and says which", () => {
  const closed: string[] = [], error = vi.spyOn(console, "error").mockImplementation(() => {});
  closeEach({ first: () => { closed.push("first"); }, broken: () => { throw new Error("disk"); }, last: () => { closed.push("last"); } });
  expect(closed).toEqual(["first", "last"]);
  expect(error.mock.calls).toEqual([["shutdown: broken did not close (disk)"]]);
  error.mockRestore();
});

describe("the server's own stop", () => {
  const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
  const from = source.indexOf("createGracefulShutdown({\n"), exit = source.indexOf("exit: (code) =>", from), end = source.indexOf("\n});", exit);
  const cleanup = source.slice(from, exit), last = source.slice(exit, end);

  // The cleanup runs while the server still takes messages, and a turn that starts then reads these.
  it.each(["workLines.close()", "eventChannels.release()", "messengerHost.release()", "closeMessageDb()", "closeThreadRows()"])("closes a database only at the very end: %s", (close) => {
    expect(from > 0 && exit > from && end > exit).toBe(true);
    expect([cleanup.includes(close), last.split(close).length - 1]).toEqual([false, 1]);
  });
});
