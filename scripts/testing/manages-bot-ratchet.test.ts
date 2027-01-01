// What a bot's manager may do is asked per bot (server/host/bot-manages.ts), so the group's responsible is not left
// out (2026-12-13-11). A file that asks for `bots.manage` over every bot says here why it does.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Any check of the permission itself: may(…), holds(…), has("bots.manage"). */
const ASKS = /\b(?:may|holds|has)\([^()\n]*"bots\.manage"\)/g;

const OVER_EVERY_BOT: Record<string, string> = {
  "server/routes/bot-unit.ts": "a bot in no group, or taken out of its group, is not the responsible's to move",
  "server/host/org-setup-host.ts": "a plan moving a bot: the permission over every bot, or else the responsibility for both ends (mayMoveBot)",
  "server/host/bot-manages.ts": "the per-bot rule itself",
  "server/host/connection-asks-host.ts": "who may save a bot's apps, asked beside mayManageBot, to tell of an account that is gone",
  "server/host/bot-floor.ts": "an owner who answers for the group too is still held by what a manager closed; the responsibility is asked beside it",
  "server/host/born-host.ts": "a new bot is in no group yet: whoever manages every bot stands as its editor, and the responsibility is asked beside it",
  "server/host/may-connect.ts": "the responsibility is asked beside it, and an owner who answers for the group too is still held by what a manager closed",
  "server/host/bot-owner-gate.ts": "asks the responsibility right after; its second check keeps the owner's view of others' conversations",
  "server/host/bot-delete-refusal.ts": "after mayManageBot refused: the owner's way, or the plain refusal",
  "server/routes/bot-patch.ts": "asks mayManageBot for what stays within the bot",
  "server/routes/bot-access.ts": "who may use a bot is not the group's to say",
  "server/routes/team-owners.ts": "whose a bot or a room thread is, and the list of who manages bots",
  "server/routes/bots-create.ts": "a new bot is in no group yet (F4)",
  "server/routes/channels.ts": "a room is not one bot",
  "server/host/restoring-host.ts": "a restored bot is a new one, in no group yet, held to the default as in bots-create.ts",
  "server/routes/local-apps.ts": "a saved app belongs to no bot",
  "server/routes/bot-messages.ts": "the team's review of shared notes also takes bots.trust, which responsibility never gives",
  "server/host/visibility-host.ts": "marks the viewer who manages every bot; the responsible is added per bot by VisibleSet",
  "server/host/bot-operate.ts": "the same mark for a person known by key; operating still takes reading the conversation",
  "server/host/person-notifications.ts": "the same mark for a person's notification list",
  "server/host/team-owners.ts": "asks without an owner fall to managers of every bot; a group's responsible is not asked in their place",
  "server/host/person-briefs.ts": "same rule as team-owners.ts, for the daily brief",
  "server/host/run-owner.ts": "taking over another person's run is about their conversation, not the bot's settings",
  "server/host/event-channel-readiness.ts": "who answers for a channel of a group: its responsible, or whoever manages every bot",
  "server/host/event-channel-view.ts": "entry channels are the team's, not one bot's",
  "server/host/studio-host.ts": "not asked of who acts: whether the person being taken off a bot still changes every bot by their role",
  "server/host/stream-authority.ts": "live streams follow the session's permissions (F7)",
};

function asking(): Record<string, number> {
  const found: Record<string, number> = {};
  for (const folder of ["server/routes", "server/host"]) {
    for (const file of readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
      const path = `${folder}/${file}`;
      const count = readFileSync(join(ROOT, path), "utf8").match(ASKS)?.length;
      if (count) found[path] = count;
    }
  }
  return found;
}

describe("asking for bots.manage instead of who manages the bot", () => {
  it("happens only where listed, with the reason", () => {
    expect(Object.keys(asking()).filter((path) => !OVER_EVERY_BOT[path])).toEqual([]);
  });

  it("lists no file that stopped asking", () => {
    expect(Object.keys(OVER_EVERY_BOT).filter((path) => !asking()[path])).toEqual([]);
  });
});
