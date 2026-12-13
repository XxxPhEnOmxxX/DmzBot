import { describe, expect, it } from "vitest";

import { BOT_BODY_IDS, DEFAULT_MASCOT_BODY, botBodyId, botBodySchema } from "./bot-body.ts";
import { legacyAvatarIds } from "./ipe-avatar.ts";

describe("bodies saved before the avatar collection", () => {
  it("reads every one the compatibility map knows, and nothing else", () => {
    expect([...BOT_BODY_IDS, "classic"].sort()).toEqual(Object.keys(legacyAvatarIds).sort());
    for (const id of BOT_BODY_IDS) expect(botBodySchema.safeParse(id).success, id).toBe(true);
    for (const id of ["classic", "hexagram", "toString", "", null]) expect(botBodySchema.safeParse(id).success, String(id)).toBe(false);
  });

  it("falls back to the cursor for anything it does not know", () => {
    expect(botBodyId("pumpkin")).toBe("pumpkin");
    expect(botBodyId("laddu")).toBe("laddu");
    expect(botBodyId("star")).toBe("star");
    expect(botBodyId("obj-ghost")).toBe("obj-ghost");
    expect(botBodyId("hexagram")).toBe(DEFAULT_MASCOT_BODY);
    expect(botBodyId(undefined)).toBe("cursor");
  });
});
