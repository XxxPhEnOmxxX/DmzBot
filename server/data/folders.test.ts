import { describe, expect, it } from "vitest";

import { dataFolders } from "./folders.ts";

const at = { botId: "bot", own: "/data/task-workspaces/bot/t1", common: "/data/workspaces/bot", layer: "/data/workspaces/bot--member-p", room: false };

describe("the folders a conversation's data comes from and goes to", () => {
  it.each([
    ["its first turn is still to come", undefined],
    ["it is pinned to its own folder", at.own],
    ["it is pinned to no folder", null],
    ["it is pinned to the bot's common folder", at.common],
  ])("are its own folder alone when %s", (_name, work) => {
    expect(dataFolders({ ...at, work })).toEqual({ cwd: at.own, load: [at.own], exportTo: at.own });
  });

  it("in a configured folder, shared by other conversations, load from it and write to the layer's", () => {
    expect(dataFolders({ ...at, work: "/srv/project" })).toEqual({ cwd: "/srv/project", load: ["/srv/project", at.layer], exportTo: at.layer });
  });

  it("in a room, which works in the bot's common folder, are the room's layer alone", () => {
    const layer = "/data/workspaces/bot--room-r";
    expect(dataFolders({ ...at, layer, room: true, work: null })).toEqual({ cwd: at.common, load: [layer], exportTo: layer });
    expect(dataFolders({ ...at, layer, room: true, work: "/srv/project" })).toEqual({ cwd: "/srv/project", load: ["/srv/project", layer], exportTo: layer });
  });
});
