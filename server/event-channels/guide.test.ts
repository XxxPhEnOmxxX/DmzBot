import { describe, expect, it } from "vitest";

import { channelCatalog } from "./catalog.ts";
import { channelGuide } from "./guide.ts";

describe("what a bot is told of events from inside", () => {
  it("is a line for each in the whole guide, with what needs a person's yes and where to see what was ignored", () => {
    const all = channelGuide();
    for (const { name, guide } of channelCatalog().lists.signals) expect(all).toContain(`${name} (${guide.line})`);
    expect(all).toMatch(/confirms[^\n]*a bot may return[^\n]*questions/);
    expect(all).toMatch(/sample[^\n]*ignored/);
    expect(Buffer.byteLength(all)).toBeLessThanOrEqual(4_000);
  });

  it("is how to try one, with the detail of each, and of nothing else", () => {
    for (const { name } of channelCatalog().lists.signals) expect(channelGuide(name)).toContain('{"inside":"<its name in internal>","fields":{}}');
    expect(channelGuide("source")).toContain("internal?: by name, one of signals");
    expect(channelGuide("wake")).not.toContain('"inside"');
  });
});
