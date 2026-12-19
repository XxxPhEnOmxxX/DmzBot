import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";

import { INSTALL_KINDS, installKind, updateCommand } from "./update-check.ts";

const root = ["", "srv", "DmzBot", "server"].join(sep);
const places = [root, ["", "srv", "node_modules", "dmzbot", "server"].join(sep)];
const files = [[], ["/.dockerenv"], ["/run/.containerenv"], [join(root, "..", ".git")]];
const envs: NodeJS.ProcessEnv[] = [{}, { DMZ_PODMAN_SERVICE: "~/.local/share/dmzbot" }, { DMZ_INSTALLED_BY: "desktop-ssh" }];

describe("the install kinds of a server", () => {
  it("never include the desktop app: no server is updated by one", () => {
    expect(INSTALL_KINDS).not.toContain("desktop");
  });

  it("are the only values installKind answers, whatever the host looks like", () => {
    for (const managed of [true, false]) for (const serverRoot of places) for (const present of files) for (const env of envs) {
      const kind = installKind({ managed, serverRoot, exists: (path) => present.includes(path), env });
      expect(INSTALL_KINDS).toContain(kind);
      expect(kind).not.toBe("desktop");
    }
  });

  it("give no update command for a desktop install", () => {
    expect(updateCommand("desktop" as never, { version: "0.1.194", stable: true })).toBeUndefined();
  });
});
