// The fixture's entry points start in server mode (2026-12-14-26): the server never runs in local mode.
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";

import { launchVerificationServer, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { launchRestartableServer } from "./restartable-server.ts";
import { BASE, useIndexServer } from "./index-fixture.ts";

const environment = () => verificationServerEnvironment({}, join(tmpdir(), "dmz-fixture-default"), 9100);

describe("a fixture nobody gave a mode", () => {
  it("has server mode's environment", () => {
    expect(environment()).toMatchObject({ DMZ_PUBLIC_URL: "https://dmz.example.test" });
    expect(environment()).not.toHaveProperty("DMZ_MODE");
    expect(environment()).not.toHaveProperty("DMZ_LOOPBACK_TRUST");
  });

  it("switches the mandatory sandbox off, since its bots are fakes; a test that asks for it keeps it", () => {
    expect(environment().DMZ_BOT_BOX).toBe("0");
    expect(verificationServerEnvironment({ DMZ_BOT_BOX: "required" }, join(tmpdir(), "dmz-fixture-default"), 9100).DMZ_BOT_BOX).toBe("required");
  });

  it("is what `ui launch` starts, with or without --server-mode: there is no other", async () => {
    expect(await import("../../scripts/testing/control-dmz-ui.ts")).not.toHaveProperty("uiServerMode");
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
