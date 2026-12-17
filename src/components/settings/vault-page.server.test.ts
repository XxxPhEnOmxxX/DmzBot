// On a server the Vault holds each person's own card secrets too (2026-12-17-34), so its page is everyone's.
import { describe, expect, it } from "vitest";

import { fullContext, visiblePages } from "./settings-index";

describe("the Vault page on a server", () => {
  it("is shown to a member with no permission at all, and to no desktop client", () => {
    const member = fullContext({ desktop: false, here: false, identity: true, can: () => false });
    expect(visiblePages(member).map((page) => page.id)).toContain("vault");
    expect(visiblePages({ ...member, client: true }).map((page) => page.id)).not.toContain("vault");
  });
});
