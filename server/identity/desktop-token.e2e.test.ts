// Q318 of 2026-12-14-26: a server-mode server has no desktop owner. It refuses to start as the desktop's child, which is
// the only way a server is handed the capability, and the capability's header opens nothing without a person's session.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../../scripts/control-dmz.ts";
import { fixtureFetch } from "../testing/fixture-fetch.ts";

const token = randomBytes(32).toString("base64url");
const launch = (parentEnv: NodeJS.ProcessEnv) => launchVerificationServer(parentEnv,
  undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });

it("refuses to start as the desktop app's child", async () => {
  await expect(launch({ ...process.env, DMZ_TEST_DESKTOP_OWNER_TOKEN: token }).then((fixture) => fixture.close()))
    .rejects.toThrow(/server mode cannot run inside the desktop app/);
}, 60_000);

it("gives the desktop's owner header no authority", async () => {
  const fixture = await launch(process.env);
  try {
    const saved = () => readFileSync(join(fixture.info.dataDir, "config.json"), "utf8");
    const bots = async () => (await fixture.api!("GET", "/api/bots?messages=0")).body.bots.length as number;
    const before = saved(), count = await bots();
    const headers = { "x-dmzbot-desktop-owner": token, "content-type": "application/json" };
    const writes = [
      ["/api/config", { method: "PATCH", headers, body: JSON.stringify({ everyBotRules: "from the desktop" }) }],
      ["/api/bots", { method: "POST", headers, body: JSON.stringify({ name: "From the desktop" }) }],
      ["/api/config/reload", { method: "POST", headers }],
    ] as const;
    for (const [path, init] of writes) {
      expect((await fixtureFetch(fixture.info.url + path, init, null)).status, `${path} through the proxy`).toBe(401);
      expect((await fetch(fixture.info.url + path, init)).status, `${path} from this machine`).toBe(401);
    }
    // Signed in as the owner, the header still opens nothing only the desktop may do.
    expect((await fixtureFetch(`${fixture.info.url}/api/config/reload`, { method: "POST", headers }, fixture.auth!)).status).toBe(403);
    expect(saved()).toBe(before);
    expect(await bots()).toBe(count);
  } finally {
    await fixture.close();
  }
}, 60_000);
