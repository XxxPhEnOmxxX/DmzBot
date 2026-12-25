// On a real server, deleting a room takes the tables only it could reach, unless whoever runs the server turned that off
// (2026-12-22-08). The layer's folder is made by hand: what is tested is the wiring, not the database.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureApi } from "./testing/fixture-fetch.ts";

it.each([["unset", undefined, true], ["off", "off", false]] as const)("with DMZ_DATA_CLEANUP %s, deleting a room removes its tables: %s", async (_name, value, removes) => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "happy", DMZ_DATA_CLEANUP: value });
  try {
    const api = fixtureApi(fixture.info.url, fixture.auth!);
    const control = (args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
    expect(((await api("GET", "/api/config")).body as any).features.dataCleanup).toBe(removes);
    const { bot } = await control(["new-bot", "--name", "Analyst"]);
    const made = await api("POST", "/api/groups", { name: "Numbers", memberIds: [bot.id] });
    expect(made.status).toBe(201);
    const room = (made.body as any).group.id;
    const layer = join(fixture.info.dataDir, "bots", `${bot.id}--room-${room}`);
    mkdirSync(layer, { recursive: true });
    writeFileSync(join(layer, "sheet.json"), "{}");
    expect((await api("DELETE", `/api/groups/${room}`)).status).toBe(200);
    if (removes) await vi.waitFor(() => expect(existsSync(layer)).toBe(false), { timeout: 20_000 });
    else {
      await new Promise((done) => setTimeout(done, 2_000));
      expect(existsSync(layer)).toBe(true);
    }
  } finally {
    await fixture.close();
  }
}, 180_000);
