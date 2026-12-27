import { mkdirSync, rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import type { Notification, NotificationLogEntry, NotifyKind } from "../../shared/notification.ts";
import { createAskRouting } from "../ask-routing.ts";
import { BOT_MANAGERS_KEY, memberAudience, roomAudience, type Audience } from "../audience.ts";
import { VisibleSet } from "../bot-visibility.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { DATA_DIR } from "../config.ts";
import { closeMessageDb, insertNotificationLog, recentNotificationLog } from "../message-db.ts";
import { personKeyOf } from "../person-key.ts";
import { listingOf } from "../routes/notifications.ts";
import { notificationWithPerson } from "./notification-person.ts";

const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego"), MIA = personKeyOf("mia");
const AUDIENCES: Record<string, Audience> = {
  "ana-chat": memberAudience(ANA), "diego-chat": memberAudience(DIEGO), room: roomAudience("r1"), "hidden-room": roomAudience("r2"),
  lost: memberAudience(BOT_MANAGERS_KEY), nobodys: memberAudience(CLOUD_NOBODY_KEY), outside: memberAudience(CLOUD_OUTSIDE_KEY),
};
const audienceOf = (threadId: string): Audience => AUDIENCES[threadId] ?? memberAudience(CLOUD_NOBODY_KEY);
const BOTS = [
  { id: "shared", threadId: "ana-chat", createdBy: ANA, tasks: ["ana-chat", "diego-chat", "lost", "nobodys", "outside"].map((threadId) => ({ threadId })) },
  { id: "diegos", threadId: "unused", createdBy: DIEGO, visibility: { people: [DIEGO] } },
];
const GROUPS = [{ id: "r1", threadId: "room", memberIds: ["shared"] }, { id: "r2", threadId: "hidden-room", memberIds: ["diegos"] }];
const KINDS: NotifyKind[] = ["done", "question", "approval", "turn-failed", "mention", "notice"];

const stamp = (notification: Notification) => notificationWithPerson(notification, { audienceOf, isPerson: (key) => [ANA, DIEGO, MIA].includes(key) });
const routing = createAskRouting({ audienceOf, bot: (id) => BOTS.find((bot) => bot.id === id), personKeyOf: (owner) => owner });
const listing = (person: string) => {
  const manages = person === MIA;
  const visible = new VisibleSet(BOTS, GROUPS, { kind: "member", person, ...(manages ? { manages: true as const } : {}) }, undefined, { of: audienceOf, person });
  return listingOf({ seen: (threadId) => !visible.hides(threadId), spend: false, disk: false, reader: person,
    reaches: (entry) => routing.notificationReaches({ person, admin: manages }, entry) });
};

describe("the person written on a private chat's notification", () => {
  beforeEach(() => { closeMessageDb(); rmSync(DATA_DIR, { recursive: true, force: true }); mkdirSync(DATA_DIR, { recursive: true }); });

  it("changes nothing about who reads it, by the app's own rule and out of the database", () => {
    const plain = Object.keys(AUDIENCES).flatMap((threadId, t) => KINDS.map((kind, k): NotificationLogEntry =>
      ({ id: `${threadId}:${kind}`, at: t * 100 + k, kind, botId: threadId === "hidden-room" ? "diegos" : "shared", botName: "B", threadId, title: "", body: "", read: false })));
    for (const entry of plain) insertNotificationLog({ ...entry, ...stamp(entry) });
    const before = (person: string) => plain.filter(listing(person)).map((entry) => entry.id).sort();
    const after = (person: string) => recentNotificationLog(undefined, person).filter(listing(person)).map((entry) => entry.id).sort();
    for (const person of [ANA, DIEGO, MIA]) expect(after(person)).toEqual(before(person));

    const threads = (person: string) => [...new Set(after(person).map((id) => id.split(":")[0]))];
    expect(threads(ANA)).toEqual(["ana-chat", "room"]);
    expect(threads(DIEGO)).toEqual(["diego-chat", "hidden-room", "room"]);
    expect(threads(MIA), "who manages bots reads the chats that lost their person, and nobody's private one").toEqual(["lost", "room"]);
  });

  it("does not let the person written widen who reads: the conversation is still asked", () => {
    insertNotificationLog({ id: "x", at: 1, kind: "done", botId: "shared", botName: "B", threadId: "diego-chat", title: "", body: "", read: false, forPerson: ANA });
    expect(recentNotificationLog(undefined, ANA)).toHaveLength(1);
    expect(recentNotificationLog(undefined, ANA).filter(listing(ANA))).toEqual([]);
  });
});
