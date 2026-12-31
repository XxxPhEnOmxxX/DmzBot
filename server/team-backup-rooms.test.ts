import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { DATA_DIR } from "./config.ts";
import type { Routine } from "./routines.ts";
import { Store } from "./store.ts";
import { createTeamBackup } from "./team-backup.ts";
import { parseTeamBackup } from "../shared/team-backup.ts";
import type { WebhookTrigger } from "../shared/webhooks.ts";

const selection = () => ({ instanceId: "fixture", model: "fixture-model" });

function fixture() {
  const store = new Store(selection);
  const mine = store.createBot({ name: "Mine" }, { seedMessages: false });
  const theirs = store.createBot({ name: "Theirs" }, { seedMessages: false });
  const room = store.createGroup("Zebra room", [mine.id, theirs.id], false, { bulletin: "Zebra bulletin", completed: true });
  store.appendMessage(room.threadId, { role: "user", kind: "text", text: "Zebra message" });
  return { store, mine, theirs, room };
}

describe("rooms in a team backup", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("leaves out a room the exporter reads nothing of, warnings included", () => {
    const { store, theirs, room } = fixture();
    store.deleteBot(theirs.id);
    const file = createTeamBackup(store, [], "Team", (threadId) => threadId !== room.threadId);
    expect(file.groups).toEqual([]);
    expect(JSON.stringify(file)).not.toContain("Zebra");
    expect(file.warnings).toEqual([]);
  });

  it("opens on a conversation it carries when the room's active one is not the exporter's to read", () => {
    const { store, room } = fixture();
    const first = room.threadId, active = store.createGroupTask(room.id, "Kept to someone else")!;
    const file = createTeamBackup(store, [], "Team", (threadId) => threadId !== active.threadId);
    expect(file.groups).toHaveLength(1);
    expect(file.groups[0]!.activeTask).toBe(first);
    expect(parseTeamBackup(file).groups[0]!.tasks.map((task) => task.key)).toEqual([first]);
  });

  it("neither counts nor names what points to a room left out, and still counts the rest", () => {
    const { store, mine, theirs, room } = fixture();
    const goal = { name: "Zebra goal", target: "room-goal", groupId: room.id, botId: mine.id } as unknown as Routine;
    const orphan = { ...goal, name: "Zebra orphan", botId: "gone-bot" } as Routine;
    const hook = { name: "Zebra hook", botId: mine.id, groupId: room.id } as unknown as WebhookTrigger;
    const access = { sees: () => true, edits: (botId: string) => botId === mine.id };
    const exported = (routines: Routine[], webhooks: WebhookTrigger[]) => createTeamBackup(store, routines, "Team", (threadId) => threadId !== room.threadId, undefined, { webhooks, apps: [] }, undefined, access).warnings;
    const locked = "1 bot(s) are not included because you may not edit them.";

    expect(exported([goal, orphan], [hook])).toEqual([locked]);
    expect(exported([goal, { name: "Daily", botId: theirs.id } as unknown as Routine], [hook, { name: "Hook", botId: theirs.id } as unknown as WebhookTrigger])).toEqual([
      locked,
      expect.stringMatching(/^1 webhook\(s\) or app event\(s\) are not included/),
      expect.stringMatching(/^1 routine\(s\) are not included/),
    ]);
  });

  it("carries a readable room that has no conversation record with its one conversation", () => {
    const { store, room } = fixture();
    delete store.group(room.id)!.tasks;
    const file = createTeamBackup(store, [], "Team");
    expect(file.groups[0]!.tasks).toMatchObject([{ key: room.threadId }]);
  });
});
