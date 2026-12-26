import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// config.ts resolves DATA_DIR at import time; isolate before importing.
process.env.DMZ_DATA_DIR = mkdtempSync(join(tmpdir(), "dmz-group-skills-"));

const library = await import("./skill-library.ts");
const skills = await import("./skills.ts");
const { configureUnitAccess } = await import("./unit-access.ts");
const { GROUP_SKILLS_FILE, readGroupSkills } = await import("./department-skills.ts");
const { restoreBotSkillsFromLibrary } = await import("./skills-library-migration.ts");
const { createSkillsLibraryHost } = await import("./host/skills-library.ts");
type AppConfig = import("./config.ts").AppConfig;
type BotRecord = import("./store.ts").BotRecord;
type Store = import("./store.ts").Store;

const SKILL = (name: string) => `---\nname: ${name}\ndescription: How this team files an expense.\n---\n\n# ${name}\n\nFile it.\n`;
let sequence = 0;
const unique = (prefix: string) => `${prefix}-${++sequence}`;
const units = new Map<string, { parentId: null; defaultLevel: "chat"; archived: boolean; name: string }>();
configureUnitAccess({ read: () => ({ units, people: new Map() }), active: () => new Set() });
afterAll(() => configureUnitAccess(null));
const group = (prefix: string) => {
  const id = unique(prefix);
  units.set(id, { parentId: null, defaultLevel: "chat", archived: false, name: id });
  return id;
};
const librarySkill = (prefix: string) => {
  const name = unique(prefix);
  expect(library.installLibrarySkill({ name, instructions: SKILL(name), source: "lib", reviewState: "approved" })).not.toHaveProperty("error");
  return name;
};
const groupsOf = (name: string, root = library.skillsLibraryRoot()) => readGroupSkills(root).withSkill(name);
const names = (bot: Parameters<typeof skills.resolveBotSkills>[0], assigned: string[] = []) =>
  skills.resolveBotSkills(bot, assigned).map((skill) => skill.name);

describe("a group's library skills", () => {
  it("reaches every bot in the group, including one that joins later, and no bot outside it", () => {
    const sales = group("sales");
    const ops = group("ops");
    const name = librarySkill("expense");
    expect(library.setLibrarySkillGroups(name, [sales])).toEqual({ groups: [sales] });

    expect(names({ id: unique("member"), unitId: sales })).toContain(name);
    expect(names({ id: unique("joined-later"), unitId: sales })).toContain(name);
    expect(names({ id: unique("other"), unitId: ops })).not.toContain(name);
    expect(names({ id: unique("loose") })).not.toContain(name);
    expect(skills.resolveBotSkills({ id: unique("member"), unitId: sales }, []).find((skill) => skill.name === name)).toMatchObject({ via: "group" });
  });

  it("leaves with the bot, and an explicit assignment outlives the move", () => {
    const sales = group("sales");
    const ops = group("ops");
    const name = librarySkill("leave");
    library.setLibrarySkillGroups(name, [sales]);
    const bot = unique("mover");

    expect(names({ id: bot, unitId: sales })).toContain(name);
    expect(names({ id: bot, unitId: ops })).not.toContain(name);
    expect(names({ id: bot, unitId: ops }, [name])).toContain(name);
  });

  it("lets one bot opt out while its teammates keep the skill; an assignment still wins", () => {
    const sales = group("sales");
    const name = librarySkill("opt-out");
    library.setLibrarySkillGroups(name, [sales]);
    const bot = { id: unique("quiet"), unitId: sales };
    const mate = { id: unique("mate"), unitId: sales };

    expect(library.unassignLibrarySkill(bot, name, [])).toEqual({ unassigned: true });
    expect(names(bot)).not.toContain(name);
    expect(names(mate)).toContain(name);
    expect(skills.listBotSkillsWithOrigin(bot, []).library.map((skill) => skill.name)).toContain(name);
    expect(names(bot, [name])).toContain(name);
  });

  it("refuses an unknown group or skill and changes nothing", () => {
    const sales = group("sales");
    const name = librarySkill("refuse");
    library.setLibrarySkillGroups(name, [sales]);
    expect(library.setLibrarySkillGroups(name, [sales, unique("nowhere")])).toHaveProperty("error");
    expect(library.setLibrarySkillGroups(unique("missing"), [sales])).toEqual({ absent: true });
    expect(groupsOf(name)).toEqual([sales]);
    expect(library.setLibrarySkillGroups(name, [])).toEqual({ groups: [] });
    expect(names({ id: unique("bot"), unitId: sales })).not.toContain(name);
  });

  it("grants nothing from a file it cannot read, and refuses to overwrite it", () => {
    const sales = group("sales");
    const name = librarySkill("damaged");
    library.setLibrarySkillGroups(name, [sales]);
    const path = join(library.skillsLibraryRoot(), GROUP_SKILLS_FILE);
    const good = readFileSync(path, "utf8");
    writeFileSync(path, "{ not json");
    try {
      expect(names({ id: unique("bot"), unitId: sales })).not.toContain(name);
      expect(library.setLibrarySkillGroups(name, [sales])).toHaveProperty("error");
      expect(readFileSync(path, "utf8")).toBe("{ not json");
    } finally {
      writeFileSync(path, good);
    }
  });

  it("treats a file with an invalid skill name as damaged", () => {
    const sales = group("sales");
    const name = librarySkill("strict");
    library.setLibrarySkillGroups(name, [sales]);
    const path = join(library.skillsLibraryRoot(), GROUP_SKILLS_FILE);
    const good = readFileSync(path, "utf8");
    const key = sales;
    const bad = JSON.stringify({ ...JSON.parse(good), [key]: [name, "Not A Skill"] });
    writeFileSync(path, bad);
    try {
      expect(names({ id: unique("bot"), unitId: sales })).not.toContain(name);
      expect(library.setLibrarySkillGroups(name, [])).toHaveProperty("error");
      expect(readFileSync(path, "utf8")).toBe(bad);
    } finally {
      writeFileSync(path, good);
    }
  });

  it("refuses a skill rename while the group file is invalid, and leaves it as it is", () => {
    const from = librarySkill("rename-blocked");
    const path = join(library.skillsLibraryRoot(), GROUP_SKILLS_FILE);
    const good = readFileSync(path, "utf8");
    const bad = JSON.stringify({ ...JSON.parse(good), broken: 42, other: [from] });
    writeFileSync(path, bad);
    try {
      const sha256 = library.readSkillLibraryIndex()[from]!.sha256;
      expect(library.renameLibrarySkill({ from, to: unique("rename-target"), expectSha256: sha256 })).toHaveProperty("error");
      expect(readFileSync(path, "utf8")).toBe(bad);
      expect(library.readSkillLibraryIndex()[from]).toBeDefined();
    } finally {
      writeFileSync(path, good);
    }
  });

  it("checks an own __proto__ entry like any other", () => {
    const sales = group("sales");
    const name = librarySkill("proto-damaged");
    library.setLibrarySkillGroups(name, [sales]);
    const path = join(library.skillsLibraryRoot(), GROUP_SKILLS_FILE);
    const good = readFileSync(path, "utf8");
    const bad = JSON.stringify({ ...JSON.parse(good), ["__proto__"]: "not a list" });
    writeFileSync(path, bad);
    try {
      expect(names({ id: unique("bot"), unitId: sales })).not.toContain(name);
      expect(library.setLibrarySkillGroups(name, [])).toHaveProperty("error");
      const sha256 = library.readSkillLibraryIndex()[name]!.sha256;
      expect(library.renameLibrarySkill({ from: name, to: unique("proto-target"), expectSha256: sha256 })).toHaveProperty("error");
      expect(readFileSync(path, "utf8")).toBe(bad);
    } finally {
      writeFileSync(path, good);
    }
  });

  it("keeps a valid own __proto__ entry through a skill rename", () => {
    const sales = group("sales");
    const from = librarySkill("proto-rename");
    const to = unique("proto-renamed");
    library.setLibrarySkillGroups(from, [sales]);
    const path = join(library.skillsLibraryRoot(), GROUP_SKILLS_FILE);
    const good = readFileSync(path, "utf8");
    writeFileSync(path, JSON.stringify({ ...JSON.parse(good), ["__proto__"]: [from] }));
    try {
      const sha256 = library.readSkillLibraryIndex()[from]!.sha256;
      expect(library.renameLibrarySkill({ from, to, expectSha256: sha256 })).toMatchObject({ name: to });
      const after = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
      expect(Object.hasOwn(after, "__proto__")).toBe(true);
      expect(after["__proto__"]).toEqual([to]);
      expect(groupsOf(to)).toContain(sales);
    } finally {
      const after = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
      delete after["__proto__"];
      writeFileSync(path, JSON.stringify(after));
    }
  });

  it("keeps the group's grant when the skill is renamed", () => {
    const sales = group("sales");
    const from = librarySkill("before-rename");
    const to = unique("after-rename");
    library.setLibrarySkillGroups(from, [sales]);
    const sha256 = library.readSkillLibraryIndex()[from]!.sha256;

    expect(library.renameLibrarySkill({ from, to, expectSha256: sha256 })).toMatchObject({ name: to });
    expect(groupsOf(to)).toEqual([sales]);
    expect(names({ id: unique("bot"), unitId: sales })).toContain(to);
  });

  it("shows a group's skill for review to a bot with no assignments of its own", () => {
    const sales = group("sales");
    const name = librarySkill("review");
    library.setLibrarySkillGroups(name, [sales]);
    const bot = { id: unique("reviewer"), unitId: sales } as BotRecord;
    const host = createSkillsLibraryHost({
      store: { bot: () => bot, messagesFor: () => [], taskByThread: () => undefined } as unknown as Store,
      cfg: { features: { skillsLibrary: true } } as AppConfig,
      appendSkillRequestCard: () => ({ requestId: "", summary: "" }),
    });

    expect(host.reviewSkills(bot.id, []).map((skill) => skill.name)).toContain(name);
  });

  it("reads group grants from the library it restores from", () => {
    const sales = group("sales");
    const name = unique("elsewhere");
    const root = join(mkdtempSync(join(tmpdir(), "dmz-group-root-")), "skills-library");
    mkdirSync(root, { recursive: true });
    expect(library.installLibrarySkill({ name, instructions: SKILL(name), source: "lib", reviewState: "approved", root })).not.toHaveProperty("error");
    expect(library.setLibrarySkillGroups(name, [sales], root)).toEqual({ groups: [sales] });
    expect(groupsOf(name)).toEqual([]);

    const bot = { id: unique("elsewhere-bot"), unitId: sales };
    const report = restoreBotSkillsFromLibrary(bot, root);
    expect(report.outcomes.find((outcome) => outcome.name === name)).toMatchObject({ outcome: "restored" });
  });

  it("restores a private copy for a group's bot when the library is switched off", () => {
    const sales = group("sales");
    const name = librarySkill("rollback");
    library.setLibrarySkillGroups(name, [sales]);
    const bot = { id: unique("rollback-bot"), unitId: sales };

    const report = restoreBotSkillsFromLibrary(bot);
    expect(report.outcomes.find((outcome) => outcome.name === name)).toMatchObject({ outcome: "restored" });
    expect(skills.listSkills(bot.id).map((skill) => skill.name)).toContain(name);
  });
});
