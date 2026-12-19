import { afterEach, describe, expect, it, vi } from "vitest";
import { browserCanRecord, serverHears } from "./listening";

afterEach(() => vi.unstubAllGlobals());

describe("browserCanRecord", () => {
  it("is false without a window", () => {
    vi.stubGlobal("window", undefined);
    expect(browserCanRecord()).toBe(false);
  });
  it("needs a secure context and getUserMedia", () => {
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => {} } });
    expect(browserCanRecord()).toBe(true);
    vi.stubGlobal("window", { isSecureContext: false });
    expect(browserCanRecord()).toBe(false);
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", { mediaDevices: undefined });
    expect(browserCanRecord()).toBe(false);
  });
});

describe("serverHears", () => {
  it("is only true for hearing === true", () => {
    expect(serverHears({ hearing: true } as never)).toBe(true);
    expect(serverHears({ hearing: false } as never)).toBe(false);
    expect(serverHears({} as never)).toBe(false);
    expect(serverHears(null)).toBe(false);
  });
});
