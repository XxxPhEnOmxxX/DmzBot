import { describe, expect, it } from "vitest";

import { chiefOfStaffPrompt, chiefOfStaffSystemPrompt } from "./chief-of-staff.ts";
import { peerRosterPrompt, peerRosterSystemPrompt, type RosterMember } from "./peer-roster.ts";
import { departmentDirectoryPrompt } from "./section-context.ts";
import { buildSystemPrompt, teamAvailabilityPart, teamRosterPart } from "./system-prompt.ts";
import { keyedStable, rosterContextNote, withRosterNote } from "./drivers/prompt-split.ts";

const bot = (id: string, extra: Partial<RosterMember> = {}): RosterMember => ({ id, name: `Bot ${id}`, title: "Researcher", ...extra });
const team = [bot("a"), bot("b")];
const grown = [...team, bot("c", { title: "Designer" })];

describe("who is on the team and the engine process a conversation keeps", () => {
  it("a teammate's rules do not change when a bot joins; only the roster does", () => {
    const before = peerRosterPrompt(team, bot("self"));
    const after = peerRosterPrompt(grown, bot("self"));
    expect(after.rules).toBe(before.rules);
    expect(after.roster).not.toBe(before.roster);
    expect(after.roster).toContain("[id: c]");
    expect(after.rules).not.toContain("[id:");
    expect(peerRosterSystemPrompt(grown, bot("self"))).toBe(`${after.rules}\n${after.roster}`);
  });

  it("a Chief's rules do not change when a bot joins; only the roster does", () => {
    const chief = bot("chief", { chiefOfStaff: true });
    const before = chiefOfStaffPrompt("chief", [chief, ...team], true);
    const after = chiefOfStaffPrompt("chief", [chief, ...grown], true);
    expect(after.rules).toBe(before.rules);
    expect(after.roster).toContain("[id: c]");
    expect(after.rules).not.toContain("[id:");
    expect(chiefOfStaffSystemPrompt("chief", [chief, ...grown], true)).toBe(`${after.rules}\n${after.roster}`);
  });

  it("keeps the roster in the stable half, out of the per-turn half and out of what an engine process is keyed on", () => {
    const built = (members: RosterMember[]) => {
      const prompt = peerRosterPrompt(members, bot("self"));
      return buildSystemPrompt("You are Kiwi.", "", [
        { id: "coordination", label: "Team and who is speaking", text: ` ${prompt.rules}` },
        teamRosterPart(prompt.roster),
        teamAvailabilityPart(members),
      ]);
    };
    const [before, after] = [built(team), built(grown)];
    expect(after.stable).toContain("[id: c]");
    expect(after.roster).toContain("[id: c]");
    expect(after.stable).toContain(after.roster);
    // Availability changing every few turns re-sends the per-turn half; the roster is not part of it.
    expect(after.volatile).not.toContain("[TEAM ROSTER]");
    expect(keyedStable({ systemStable: after.stable, systemRoster: after.roster })).toBe(keyedStable({ systemStable: before.stable, systemRoster: before.roster }));
    expect(before.text).toContain(peerRosterSystemPrompt(team, bot("self")));
    expect(teamRosterPart("").text).toBe("");
  });

  it("keys no engine process on the department directory, which reaches a warm one with the roster", () => {
    const built = (directory: string) => {
      const prompt = peerRosterPrompt(team, bot("self"));
      return buildSystemPrompt("You are Kiwi.", "", [
        { id: "coordination", label: "Team and who is speaking", text: ` ${prompt.rules}` },
        teamRosterPart(prompt.roster, directory),
      ]);
    };
    const [before, after] = [built("\n\n- Design: Chief Ana; 2 bots"), built("\n\n- Design: Chief Bia; 2 bots")];
    const key = (prompt: typeof before) => keyedStable({ systemStable: prompt.stable, systemRoster: prompt.roster });
    expect(key(after)).toBe(key(before));
    expect(after.stable).toContain("Chief Bia");
    expect(withRosterNote("hello", after.roster, before.roster)).toContain("Chief Bia");
    // The directory keeps its place, right before the roster; a bot with a directory and no roster still gets it.
    expect(after.stable).toContain("Chief Bia; 2 bots\n[TEAM ROSTER]");
    expect(teamRosterPart("", "\n\n- Design: 1 bot").text).toBe("\n\n- Design: 1 bot");
  });

  it("keys no engine process on how many other groups a bot reaches", () => {
    const self = { id: "self", unitId: "u1" };
    const built = (units: string[]) => buildSystemPrompt("You are Kiwi.", "", [
      teamRosterPart("", departmentDirectoryPrompt(self, units.map((unitId, at) => ({ id: `peer-${at}`, name: "Peer", unitId })), [])),
    ]);
    const [before, after] = [built(["u2"]), built(["u2", "u3"])];
    expect(after.stable).toContain("2 other groups");
    expect(keyedStable({ systemStable: after.stable, systemRoster: after.roster })).toBe(keyedStable({ systemStable: before.stable, systemRoster: before.roster }));
  });

  it("tells a warm process the roster once it changed, and nothing while it has not", () => {
    const roster = "\n[TEAM ROSTER]\nBot c [id: c]\n[/TEAM ROSTER]";
    expect(withRosterNote("hello", roster, roster)).toBe("hello");
    const note = withRosterNote("hello", roster, "\n[TEAM ROSTER]\n[/TEAM ROSTER]");
    expect(note).toContain("It replaces the roster in your instructions");
    expect(note).toContain("Bot c [id: c]");
    expect(note.endsWith("\n\nhello")).toBe(true);
    expect(withRosterNote("hello", "", roster)).toContain("has no members now");
    expect(rosterContextNote(roster, true)).toBe(`The team roster changed since this session started. It replaces the roster in your instructions:\n\n${roster.trim()}`);
    expect(rosterContextNote("", true)).toContain("has no members now");
    expect(rosterContextNote("", false)).toBe("");
  });
});
