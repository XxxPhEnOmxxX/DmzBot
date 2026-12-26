import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";

// 2026-12-14-27, F7: a new server with the sandbox on describes its AIs while it starts, refused ones included.
it.skipIf(process.platform !== "linux")("starts a new server whose sandbox refuses some of its AIs", async () => {
  const fixture = await launchVerificationServer({ ...process.env, DMZ_BOT_BOX: "required" });
  try {
    expect(fixture.info.url).toMatch(/^http/);
  } finally {
    await fixture.close();
  }
});
