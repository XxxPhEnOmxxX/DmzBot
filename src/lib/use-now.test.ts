// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useNow } from "./use-now";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seen: number[] = [];
function Probe({ on, everyMs }: { on: boolean; everyMs?: number }) {
  seen.push(useNow(on, everyMs));
  return null;
}

describe("useNow", () => {
  let container: HTMLElement;
  beforeEach(() => {
    seen.length = 0;
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    container = document.createElement("div");
    document.body.append(container);
  });
  afterEach(() => { vi.useRealTimers(); container.remove(); });

  it("ticks every everyMs while on", () => {
    const root = createRoot(container);
    act(() => root.render(createElement(Probe, { on: true, everyMs: 1000 })));
    expect(seen.at(-1)).toBe(1_000_000);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(seen.at(-1)).toBe(1_001_000);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(seen.at(-1)).toBe(1_003_000);
    act(() => root.unmount());
  });

  it("stops ticking when turned off", () => {
    const root = createRoot(container);
    act(() => root.render(createElement(Probe, { on: true, everyMs: 1000 })));
    act(() => root.render(createElement(Probe, { on: false, everyMs: 1000 })));
    const count = seen.length;
    act(() => { vi.advanceTimersByTime(5000); });
    expect(seen.length).toBe(count);
    act(() => root.unmount());
  });
});
