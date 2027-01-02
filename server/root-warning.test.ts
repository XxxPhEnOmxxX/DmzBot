import { describe, expect, it, vi } from "vitest";

import { warnIfRunningAsRoot } from "./root-warning.ts";

describe("the startup warning for a server running as root", () => {
  it("says not to run as root, and why, without stopping the start", () => {
    const warn = vi.fn();
    warnIfRunningAsRoot(0, warn);
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/running as root.*Do not run it as root.*full access/s));
  });

  it("says nothing for any other user", () => {
    const warn = vi.fn();
    warnIfRunningAsRoot(1000, warn);
    expect(warn).not.toHaveBeenCalled();
  });
});
