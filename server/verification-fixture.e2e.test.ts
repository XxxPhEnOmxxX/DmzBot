import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { FIXTURE_STARTER_BOT_NAME, launchVerificationServer } from "../scripts/control-dmz.ts";

const launchInServerMode = () => launchVerificationServer({}, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });

// In server mode, as the seeded owner: the owner's own DmzBot (ADR 0011) is beside the starter, so the starter is the one that is no person's.
it("pins the fixture starter bot's name deterministically (#1257)", async () => {
  // The first-run seed draws a random name from server/names.ts, which includes "Quill": both launches must see the pinned name.
  for (let launch = 0; launch < 2; launch++) {
    const fixture = await launchInServerMode();
    try {
      const answer = await fixture.api!("GET", "/api/bots", undefined, { signal: AbortSignal.timeout(10_000) });
      expect(answer.status).toBe(200);
      const bots = (answer.body as { bots: Array<{ name: string; defaultBot?: { person?: string } }> }).bots;
      // The owner's own DmzBot is the second bot; the starter is the one no person owns.
      expect(bots).toHaveLength(2);
      expect(bots.filter((bot) => !bot.defaultBot?.person).map((bot) => bot.name)).toEqual([FIXTURE_STARTER_BOT_NAME]);
      expect(bots.filter((bot) => bot.defaultBot?.person)).toHaveLength(1);
    } finally {
      await fixture.close();
    }
  }
}, 120_000);

/** Installed outside anything the fixture is granted (node's own directory is its whole PATH). */
function machineInstalledCli(): string | undefined {
  const granted = dirname(process.execPath);
  for (const dir of ["/opt/homebrew/bin", "/usr/local/bin"]) {
    if (dir === granted || !existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      if (!/^[\w.-]+$/.test(name) || existsSync(join(granted, name))) continue;
      try {
        const stat = statSync(join(dir, name));
        if (stat.isFile() && stat.mode & 0o111) return name;
      } catch {}
    }
  }
  return undefined;
}

it("keeps the fixture blind to this machine's installed CLIs (#2035)", async () => {
  const cli = machineInstalledCli();
  const fixture = await launchInServerMode();
  try {
    const get = async (path: string) => {
      const answer = await fixture.api!("GET", path, undefined, { signal: AbortSignal.timeout(10_000) });
      expect(answer.status).toBe(200);
      return answer.body as Record<string, any>;
    };
    const { instances } = await get("/api/instances") as { instances: Array<{ instanceId: string; snapshot: { state: string } }> };
    expect(instances.find((instance) => instance.instanceId === "chatgpt")?.snapshot.state).toBe("unavailable");
    expect(instances.filter((instance) => instance.snapshot.state === "available").map((instance) => instance.instanceId))
      .toEqual(["claude", "grokBuild"]);
    if (cli) {
      // Each lookup restarts the login-shell PATH probe, whose result lands a moment later: ask again after it would have.
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 500));
        expect((await get(`/api/cli-candidates?name=${encodeURIComponent(cli)}`)).candidates).toEqual([]);
      }
    }
  } finally {
    await fixture.close();
  }
});
