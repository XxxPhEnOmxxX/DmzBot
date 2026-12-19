// The fixture's entry points start in server mode (2026-12-14-26): the server never runs in local mode.
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { launchVerificationServer, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { uiServerMode } from "../../scripts/testing/control-dmz-ui.ts";
import { launchRestartableServer } from "./restartable-server.ts";
import { BASE, useIndexServer } from "./index-fixture.ts";

const environment = () => verificationServerEnvironment({}, join(tmpdir(), "dmz-fixture-default"), 9100);

describe("a fixture nobody gave a mode", () => {
  it("has server mode's environment", () => {
    expect(environment()).toMatchObject({ DMZ_MODE: "server" });
    expect(environment()).not.toHaveProperty("DMZ_DEV_TRUST_LOCAL_BROWSER");
  });

  it("is what `ui launch` starts without a flag", () => {
    expect(uiServerMode({})).toBe(true);
    expect(uiServerMode({ "server-mode": true })).toBe(true);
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
