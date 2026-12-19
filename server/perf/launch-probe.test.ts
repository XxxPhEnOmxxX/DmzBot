import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("start-up work", () => {
  it("runs at once on a server, and one failing step does not stop the next", async () => {
    vi.resetModules();
    const { afterLaunchSettles } = await import("./launch-probe.ts");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ran: string[] = [];
    afterLaunchSettles(() => ran.push("sampler"));
    afterLaunchSettles(() => { throw new Error("one failing step"); });
    afterLaunchSettles(() => ran.push("update check"));
    expect(ran).toEqual(["sampler", "update check"]);
  });

  it("runs work asked for before listening once the server listens, and later work at once", async () => {
    vi.resetModules();
    const { whenListening, launchListening } = await import("./launch-probe.ts");
    const ran: string[] = [];
    whenListening(() => ran.push("early"));
    expect(ran).toEqual([]);
    launchListening();
    whenListening(() => ran.push("late"));
    expect(ran).toEqual(["early", "late"]);
  });
});
