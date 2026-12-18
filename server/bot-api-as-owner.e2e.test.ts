// A Bot API key never acts as its owner on a server: no key is marked, and the mark route answers 403 (Q355: the
// "acts as the owner" key leaves the product in 4b.4; the local-mode case that ran a marked key was dropped with it).
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, type VerificationServer } from "../scripts/control-dmz.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

let fixture: VerificationServer | undefined;
afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
});

// In server mode a server is never one person's own (server/index.ts, botApiAsOwnerAvailable), so no key acts as its owner.
it("never lets a key act as its owner in server mode, whoever asks", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MODE: "hang" }, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  const api = async (method: string, path: string, body?: unknown) => fixture!.api!(method, path, body);
  const bot = (await runControlDmz(["new-bot", "--name", "Trusted"], { env: fixture.auth!.env }) as any).bot;
  const on = await api("POST", `/api/bots/${bot.id}/bot-api`, { enabled: true });
  expect(on.body, JSON.stringify(on.body)).toMatchObject({ actsAsOwner: false, mayActAsOwner: false });
  const refused = await api("POST", `/api/bots/${bot.id}/bot-api/acts-as-owner`, { enabled: true });
  expect(refused.status, JSON.stringify(refused.body)).toBe(403);
  expect((await api("GET", `/api/bots/${bot.id}/bot-api`)).body).toMatchObject({ actsAsOwner: false, mayActAsOwner: false });
}, hostTimeout(120_000));
