import { describe, expect, it } from "vitest";

import { setLocale } from "./i18n";
import { buildTeamMapEdges, teamMapBotCount, teamMapStatus, type TeamMapSnapshot } from "./team-map";

const bots = [
  { id: "chief", name: "Atlas", section: "Work", chiefOfStaff: true, busy: true },
  { id: "maker", name: "Pixel", section: "Work" },
  { id: "home", name: "Mochi" },
  { id: "archived", name: "Old", hidden: true },
];

describe("team map projection", () => {
  it("keeps one edge per pair and gives live work priority", () => {
    const snapshot: TeamMapSnapshot = {
      collaborations: [{ groupId: "channel", botIds: ["chief", "maker"], lastAt: 10 }],
      queued: [{ sourceBotId: "chief", targetBotId: "maker", reason: "design" }],
      running: [{ sourceBotId: "chief", targetBotId: "maker", threadId: "task" }],
    };
    expect(buildTeamMapEdges(bots, snapshot)).toEqual([
      { sourceBotId: "chief", targetBotId: "maker", state: "running", groupId: undefined, threadId: "task" },
    ]);
  });

  it("keeps the work thread of a queued handoff so the row can open it", () => {
    const snapshot: TeamMapSnapshot = {
      collaborations: [],
      queued: [{ sourceBotId: "chief", targetBotId: "home", threadId: "home-task" }],
      running: [],
    };
    expect(buildTeamMapEdges(bots, snapshot)).toEqual([
      { sourceBotId: "chief", targetBotId: "home", state: "queued", threadId: "home-task" },
    ]);
  });

  it("filters archived endpoints and explains live states", () => {
    const snapshot: TeamMapSnapshot = {
      collaborations: [{ groupId: "old", botIds: ["chief", "archived"], lastAt: 10 }],
      queued: [],
      running: [],
    };
    expect(buildTeamMapEdges(bots, snapshot)).toEqual([]);
    expect(teamMapStatus(bots[0])).toEqual({ label: "Working", tone: "success" });
    expect(teamMapStatus({ id: "x", name: "X", activity: "waiting-on-you" })).toEqual({
      label: "Waiting for you",
      tone: "warning",
    });
  });

  it("puts the site a working bot is browsing into its one status line", () => {
    expect(teamMapStatus(bots[0], "example.com")).toEqual({ label: "Browsing example.com", tone: "success", browsing: "example.com" });
    expect(teamMapStatus({ id: "x", name: "X", busy: true, activity: "waiting-on-you" }, "example.com")).toEqual({ label: "Waiting for you", tone: "warning" });
    expect(teamMapStatus({ id: "x", name: "X" }, "example.com")).toEqual({ label: "Ready", tone: "idle" });
  });
});

describe("team map header", () => {
  it("counts one bot in the singular", () => {
    setLocale("en");
    expect(teamMapBotCount(1)).toBe("1 bot");
    expect(teamMapBotCount(0)).toBe("0 bots");
    expect(teamMapBotCount(2)).toBe("2 bots");
  });
});
