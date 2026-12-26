import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { belongsToComputer, TeamComputers, teamComputerAssignment, teamComputerCreate, teamComputerOwner } from "./team-computers.ts";

const directories: string[] = [];
const fixture = () => {
  const directory = mkdtempSync(join(tmpdir(), "dmz-team-computers-"));
  directories.push(directory);
  const file = join(directory, "team-computers.json");
  const environmentId = randomUUID();
  return { file, environmentId, registry: new TeamComputers(file, environmentId) };
};
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });

describe("named team computer ownership", () => {
  it("persists unassigned identities before provisioning and retries without a second owner", () => {
    const { registry, file, environmentId } = fixture();
    const requestId = randomUUID();
    const created = registry.create("Design desktop", requestId);
    expect(created).toMatchObject({ id: requestId, name: "Design desktop", general: false });
    expect(teamComputerOwner(requestId)).toBe(`computer_${requestId}`);
    expect(registry.create("Design desktop", requestId)).toEqual(created);
    expect(() => registry.create("Different name", requestId)).toThrow(/different computer/);
    registry.setProblem(requestId, "Provider unavailable");
    const restarted = new TeamComputers(file, environmentId);
    expect(restarted.list()).toHaveLength(1);
    expect(restarted.get(requestId)?.problem).toBe("Provider unavailable");
    expect(restarted.create("Design desktop", requestId)).toEqual({ ...created, problem: "Provider unavailable" });
    expect(restarted.list()).toHaveLength(1);
    restarted.setProblem(requestId);
    expect(new TeamComputers(file, environmentId).get(requestId)?.problem).toBeUndefined();
    // Windows exposes synthetic POSIX mode bits; its ACLs are not represented here.
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("has one General computer, and requires explicit unassignment before it goes to a group", () => {
    const { registry, file, environmentId } = fixture();
    const one = registry.create("One");
    const two = registry.create("Two");
    expect(registry.general()).toBeUndefined();
    registry.assign(one.id, true);
    expect(() => registry.assign(two.id, true)).toThrow(/already has/);
    expect(() => registry.assignUnit(one.id, "south")).toThrow(/Unassign/);
    registry.assign(one.id, false);
    registry.assign(two.id, true);
    registry.assignUnit(one.id, "south");
    expect(new TeamComputers(file, environmentId).general()?.id).toBe(two.id);
  });

  it("only Auto without explicit VPS inherits; permission choices and Chief grants do not", () => {
    const { registry } = fixture();
    const computer = registry.create("Shared desktop");
    registry.assign(computer.id, true);
    expect(registry.forBot({})?.id).toBe(computer.id);
    expect(registry.forBot({ cloudBackend: "box" })?.id).toBe(computer.id);
    for (const mode of ["cloud", "local", "vm", "off", "browser"]) {
      expect(registry.forBot({ computer: mode })).toBeUndefined();
    }
    expect(registry.forBot({ cloudBackend: "vps" })).toBeUndefined();
    expect(registry.forBot({ unitId: "south" })).toBeUndefined();
  });

  it("requires explicit cost and sharing acknowledgements at the API boundary", () => {
    expect(teamComputerCreate.safeParse({ requestId: randomUUID(), name: "One" }).success).toBe(false);
    expect(teamComputerCreate.safeParse({ requestId: randomUUID(), name: "One", acknowledgeCost: true, boxId: "foreign" }).success).toBe(false);
    expect(teamComputerCreate.safeParse({ requestId: randomUUID(), name: "One", acknowledgeCost: true }).success).toBe(true);
    expect(teamComputerAssignment.safeParse({ general: true }).success).toBe(false);
    expect(teamComputerAssignment.safeParse({ general: false, acknowledgeSharedAccess: true }).success).toBe(true);
  });

  it.each(["{bad", "[]", JSON.stringify({ version: 2, computers: [] })])("fails closed for malformed durable data %s", contents => {
    const { file, environmentId } = fixture();
    writeFileSync(file, contents);
    const registry = new TeamComputers(file, environmentId);
    expect(() => registry.list()).toThrow(/could not be loaded/);
    expect(() => registry.create("Replacement")).toThrow(/could not be loaded/);
    expect(() => registry.forBot({})).toThrow(/could not be loaded/);
    expect(readFileSync(file, "utf8")).toBe(contents);
  });

  it("rejects duplicate identities, team assignments and another workspace's registry", () => {
    const { file, registry, environmentId } = fixture();
    registry.create("One");
    const saved = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...saved, computers: [saved.computers[0], saved.computers[0]] }));
    expect(() => new TeamComputers(file, environmentId).list()).toThrow(/duplicate computer/);
    writeFileSync(file, JSON.stringify({ ...saved, computers: [
      { ...saved.computers[0], general: true },
      { ...saved.computers[0], id: randomUUID(), general: true },
    ] }));
    expect(() => new TeamComputers(file, environmentId).list()).toThrow(/more than one/);
    writeFileSync(file, JSON.stringify(saved));
    expect(() => new TeamComputers(file, randomUUID()).list()).toThrow(/another workspace/);
  });

  it("does not follow a registry symlink or return writable internal entries", () => {
    const { file, registry, environmentId } = fixture();
    const original = registry.create("One");
    registry.list()[0]!.general = true;
    expect(registry.get(original.id)?.general).toBe(false);
    const link = `${file}.link`;
    symlinkSync(file, link);
    expect(() => new TeamComputers(link, environmentId).list()).toThrow(/unsafe registry/);
  });
});

describe("a group's computer", () => {
  it("is the one the group's own bots use on Auto, and no bot of another group or of none", () => {
    const { registry, file, environmentId } = fixture();
    const general = registry.create("General desk");
    const group = registry.create("Group desk");
    registry.assign(general.id, true);
    registry.assignUnit(group.id, "south");
    const reopened = new TeamComputers(file, environmentId);
    expect(reopened.forBot({ unitId: "south" })?.id).toBe(group.id);
    expect(reopened.forBot({ unitId: "desk" })).toBeUndefined();
    expect(reopened.forBot({})?.id).toBe(general.id);
    expect(reopened.forBot({ unitId: "south", computer: "cloud" })).toBeUndefined();
    expect(reopened.forBot({ unitId: "south", cloudBackend: "vps" })).toBeUndefined();
  });

  it("has one owner, a group or the General one, and is unassigned before it moves", () => {
    const { registry } = fixture();
    const one = registry.create("One"), two = registry.create("Two");
    registry.assignUnit(one.id, "south");
    expect(() => registry.assignUnit(two.id, "south")).toThrow(/already has/);
    expect(() => registry.assignUnit(one.id, "north")).toThrow(/Unassign/);
    expect(() => registry.assign(one.id, true)).toThrow(/Unassign/);
    registry.assign(one.id, false);
    expect(registry.get(one.id)).toMatchObject({ general: false });
    expect(registry.get(one.id)?.unit).toBeUndefined();
    registry.assign(one.id, true);
    expect(() => registry.assignUnit(one.id, "south")).toThrow(/Unassign/);
  });

  it("is named by the assignment alone, never beside the General one", () => {
    expect(teamComputerAssignment.safeParse({ unit: "south", acknowledgeSharedAccess: true }).success).toBe(true);
    expect(teamComputerAssignment.safeParse({ unit: "south", general: true, acknowledgeSharedAccess: true }).success).toBe(false);
    expect(teamComputerAssignment.safeParse({ acknowledgeSharedAccess: true }).success).toBe(false);
  });
});

// A department has no computer of its own any more: the General one serves every bot outside a group.
describe("a department and the shared computers", () => {
  it("takes no computer by name, and its bots outside a group use the General one", () => {
    expect(teamComputerAssignment.safeParse({ section: "", acknowledgeSharedAccess: true }).success).toBe(false);
    const general = { general: true };
    expect(belongsToComputer({ section: "Design" } as { unitId?: string }, general)).toBe(true);
    expect(belongsToComputer({ unitId: "south" }, general)).toBe(false);
  });
});
