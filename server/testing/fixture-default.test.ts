// The fixture's entry points start in server mode when nobody says (2026-12-14-26): local mode is asked for by name,
// until step 4b removes it.
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { launchVerificationServer, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { uiServerMode } from "../../scripts/testing/control-dmz-ui.ts";
import { launchRestartableServer } from "./restartable-server.ts";
import { BASE, useIndexServer } from "./index-fixture.ts";

const environment = (mode?: { serverMode?: boolean }) => verificationServerEnvironment({}, join(tmpdir(), "dmz-fixture-default"), 9100, mode);

describe("a fixture nobody gave a mode", () => {
  it("has server mode's environment, and local mode's only by name", () => {
    expect(environment()).toMatchObject({ DMZ_MODE: "server" });
    expect(environment()).not.toHaveProperty("DMZ_DEV_TRUST_LOCAL_BROWSER");
    expect(environment({ serverMode: false })).not.toHaveProperty("DMZ_MODE");
    expect(environment({ serverMode: false }).DMZ_DEV_TRUST_LOCAL_BROWSER).toBe("1");
  });

  it("is what `ui launch` starts without a flag", () => {
    expect(uiServerMode({})).toBe(true);
    expect(uiServerMode({ "server-mode": true })).toBe(true);
    expect(uiServerMode({ "local-mode": true })).toBe(false);
  });

  it("is launched with its owner seeded", async () => {
    const fixture = await launchVerificationServer(process.env);
    try {
      expect(fixture.auth).toBeDefined();
      expect((await fetch(`${fixture.info.url}/api/bots`)).status).toBe(401);
      expect((await fixture.api!("GET", "/api/bots")).status).toBe(200);
    } finally {
      await fixture.close();
    }
  }, 60_000);

  it("restarts with its owner", async () => {
    const server = await launchRestartableServer();
    try {
      expect((await server.api!("GET", "/api/bots")).status).toBe(200);
    } finally {
      await server.close();
    }
  }, 60_000);
});

describe("the index suite's server, given no mode", () => {
  useIndexServer();

  it("asks every request for a person", async () => {
    expect((await fetch(`${BASE}/api/bots`)).status).toBe(401);
  });
});
