import { describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { receivesFrame, takesWholeFrame, type StreamAuthority } from "./stream-authority.ts";

const holding = (permissions: readonly Permission[], admin = false): StreamAuthority => ({ admin, may: (permission) => permissions.includes(permission) });

describe("what a stream is shown", () => {
  const onlyBots = holding(["bots.manage"]);

  it("gives whole bots to who manages bots, and no other frame in the admin form", () => {
    expect(takesWholeFrame(onlyBots, "bot", undefined)).toBe(true);
    for (const kind of ["group", "sections", "config"]) expect([kind, takesWholeFrame(onlyBots, kind, undefined)]).toEqual([kind, false]);
  });

  it("keeps a bot in the member's form for who does not manage bots", () => {
    expect(takesWholeFrame(holding(["audit.view"]), "bot", undefined)).toBe(false);
  });

  it("sends a frame of one area whole to whoever passed it, and the admin scope takes every frame whole", () => {
    expect(takesWholeFrame(onlyBots, "notify", "usage.manage")).toBe(true);
    expect(takesWholeFrame(holding([], true), "group", undefined)).toBe(true);
  });

  it("tells of a change to the groups only the streams of who may read them: a signed-in person, never a script", () => {
    expect(receivesFrame({ person: {} }, "org")).toBe(true);
    expect(receivesFrame({ person: { token: true } }, "org")).toBe(false);
    expect(receivesFrame({}, "org")).toBe(false);
    expect(receivesFrame({ person: { token: true } }, "bot")).toBe(true);
    expect([{ person: {} }, { person: { token: true as const } }, {}].map((client) => receivesFrame(client, "studio"))).toEqual([true, false, false]);
    expect([{ person: {} }, { person: { token: true as const } }, {}].map((client) => receivesFrame(client, "demands"))).toEqual([true, false, false]);
    expect([{ person: {} }, { person: { token: true as const } }, {}].map((client) => receivesFrame(client, "studio-mark"))).toEqual([true, false, false]);
  });
});
