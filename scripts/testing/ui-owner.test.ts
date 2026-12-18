import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { asOwner } from "./ui-owner.ts";

describe("the owner of a launched handle", () => {
  it("is read from the handle file, since the launcher's stdout prints no secret", () => {
    const directory = mkdtempSync(join(tmpdir(), "dmz-ui-handle-"));
    try {
      const ui = join(directory, "ui.json");
      writeFileSync(ui, JSON.stringify({ url: "http://127.0.0.1:1", cookie: "session", token: "script" }));
      expect(asOwner({ ui, url: "http://127.0.0.1:1" })).toEqual({ cookie: "session", env: { DMZBOT_URL: "http://127.0.0.1:1", DMZBOT_TOKEN: "script" } });
      writeFileSync(ui, JSON.stringify({ url: "http://127.0.0.1:1" }));
      expect(() => asOwner({ ui, url: "http://127.0.0.1:1" })).toThrow(/no cookie and no token/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
