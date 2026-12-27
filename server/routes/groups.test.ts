import { describe, expect, it, vi } from "vitest";

import { ownerTestSession } from "../testing/session.ts";
import { createGroupRoutes, type GroupRouteDeps } from "./groups.ts";

describe("PATCH /api/groups/:id/setup", () => {
  it.each([null, [], "skip"])("refuses the body %j with a 400", async (body) => {
    const handler = createGroupRoutes({
      store: { group: () => ({ id: "g1" }) },
      visibleFor: () => ({}),
    } as unknown as GroupRouteDeps);
    const path = "/api/groups/g1/setup";
    await expect(handler({ path, method: "PATCH", url: new URL(path, "http://x"), req: {}, res: {}, auth: ownerTestSession(), json: vi.fn(), readBody: async () => body } as never))
      .rejects.toMatchObject({ status: 400 });
  });
});
