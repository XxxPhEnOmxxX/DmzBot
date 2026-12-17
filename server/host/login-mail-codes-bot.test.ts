// A person's own Gmail serves only the bots they allow, so the mail-code lookup has to say which bot is asking.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import { createLoginMailCodes } from "./login-mail-codes.ts";

const turn = { botId: "b1", threadId: "t1", generation: "g1" };

describe("who the turn may read mail as", () => {
  it("is asked about the bot, both when looking for a code and when offering to connect", async () => {
    const asked: Array<string | undefined> = [];
    const codes = createLoginMailCodes({
      dataDir: mkdtempSync(join(tmpdir(), "dmz-mail-codes-bot-")), cfg: () => ({}) as AppConfig,
      composio: { configured: () => true, connectedServices: async () => ({}), relayMcp: async () => { throw new Error("no read expected"); } },
      personApps: () => ["gmail"], turnPerson: (_thread, _generation, botId) => { asked.push(botId); return null; },
      appsAccess: () => null, appAllowed: () => true, imapAccounts: () => [], imapGuard: async ({ host }) => ({ host }), unattended: () => false,
      connectCard: async () => ({ status: 409, body: { error: "no" } }),
    });
    const bot = { id: "b1", name: "Ada" };
    await codes.find(bot, turn, { site: "acme.test", boxes: 1, askedAt: 1, via: "email", now: () => 1, sleep: async () => {} }, () => true);
    await codes.offerConnect(bot, turn);
    expect(asked).toEqual(["b1", "b1"]);
  });
});
