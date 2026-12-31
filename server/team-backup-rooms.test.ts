import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { DATA_DIR } from "./config.ts";
import { Store } from "./store.ts";
import { createTeamBackup } from "./team-backup.ts";
import { parseTeamBackup } from "../shared/team-backup.ts";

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

  it("carries a readable room that has no conversation record with its one conversation", () => {
    const { store, room } = fixture();
    delete store.group(room.id)!.tasks;
    const file = createTeamBackup(store, [], "Team");
    expect(file.groups[0]!.tasks).toMatchObject([{ key: room.threadId }]);
  });
});
