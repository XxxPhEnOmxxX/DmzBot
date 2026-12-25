import { configureUnitAccess } from "./unit-access.ts";
import { rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  canCoordinateAcrossDepartments,
  departmentsLinked,
  filterDepartmentMeta,
  normalizeDepartmentCoordination,
  type DepartmentMetaSnapshot,
} from "../shared/departments.ts";
import { frameForMember, sameAudience, VisibleSet } from "./bot-visibility.ts";
import {
  createCrossDepartmentGroup,
  ensureDepartmentDefaultGroup,
  ensureTeamDefaultGroup,
  syncExistingDefaultGroups,
  type DefaultGroupsDeps,
} from "./default-groups.ts";
import {
  departmentDirectoryPrompt,
  readDepartmentCoordination,
  readDepartmentMeta,
  writeDepartmentCoordination,
  SECTION_CONTEXTS_FILE,
} from "./section-context.ts";
import type { BotRecord, GroupRecord, Store } from "./store.ts";

beforeEach(() => {
  rmSync(SECTION_CONTEXTS_FILE, { force: true });
});

afterEach(() => {
  rmSync(SECTION_CONTEXTS_FILE, { force: true });
});

function fakeBot(overrides: Partial<BotRecord> & { id: string; name: string }): BotRecord {
  return {
    threadId: `thread-${overrides.id}`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    provider: "anthropic",
    model: "claude",
    ...overrides,
  } as BotRecord;
}

function makeFakeStore(initialBots: BotRecord[], initialSections: string[]) {
  const bots = [...initialBots];
  const groups: GroupRecord[] = [];
  const sections = [...initialSections];
  let seq = 1;
  const store = {
    bots,
    groups,
    sections,
    bot: (id: string) => bots.find((b) => b.id === id),
    group: (id: string) => groups.find((g) => g.id === id),
    createGroup: (
      name: string,
      memberIds: string[],
      dm?: boolean,
      section?: string,
      setup?: { bulletin?: string; defaultResponder?: GroupRecord["defaultResponder"]; completed?: boolean; defaultKind?: GroupRecord["defaultKind"]; crossDepartment?: boolean },
    ) => {
      const id = `grp-${seq++}`;
      const record: GroupRecord = {
        id,
        threadId: `thread-${id}`,
        name,
        memberIds: [...memberIds],
        defaultResponder: setup?.defaultResponder ?? { kind: "mentions" },
        bulletin: setup?.bulletin ?? "",
        unread: false,
        createdAt: Date.now(),
        ...(dm ? { dm: true } : {}),
        ...(section ? { section } : {}),
        ...(setup?.defaultKind ? { defaultKind: setup.defaultKind } : {}),
        ...(setup?.crossDepartment ? { crossDepartment: true } : {}),
      };
      groups.push(record);
      return record;
    },
    patchGroup: (id: string, patch: Partial<GroupRecord>) => {
      const idx = groups.findIndex((g) => g.id === id);
      if (idx === -1) return null;
      groups[idx] = { ...groups[idx], ...patch };
      return groups[idx];
    },
  } as unknown as Store;
  return { store, bots, groups, sections };
}

describe("per-department coordination helpers", () => {
  it("enforces inter-department coordination policy (off by default, all, chiefs, links, personal bots stay private)", () => {
    const engLead = fakeBot({ id: "eng-chief", name: "Eng Chief", section: "Engineering", chiefOfStaff: true });
    const engDev = fakeBot({ id: "eng-dev", name: "Eng Dev", section: "Engineering" });
    const desLead = fakeBot({ id: "des-chief", name: "Design Chief", section: "Design", chiefOfStaff: true });
    const desBot = fakeBot({ id: "des-bot", name: "Designer Bot", section: "Design" });
    const salesBot = fakeBot({ id: "sales-bot", name: "Sales Bot", section: "Sales" });
    const personal = fakeBot({ id: "personal", name: "My DmzBot", section: "Engineering", defaultBot: { person: "maya@acme.com", at: Date.now() } as BotRecord["defaultBot"] });

    // Off by default
    expect(canCoordinateAcrossDepartments(engLead, desLead, readDepartmentCoordination())).toBe(false);

    // Enabled for all bots
    const allPolicy = writeDepartmentCoordination({ enabled: true, mode: "all" });
    expect(canCoordinateAcrossDepartments(engDev, desBot, allPolicy)).toBe(true);
    expect(canCoordinateAcrossDepartments(engDev, engLead, allPolicy)).toBe(true);
    expect(canCoordinateAcrossDepartments(engDev, fakeBot({ id: "eng-dev-2", name: "Eng Dev 2", section: "Engineering" }), allPolicy), "two non-Chiefs of one department").toBe(false);
    expect(canCoordinateAcrossDepartments(engDev, engLead, { enabled: false, mode: "all" })).toBe(false);
    expect(canCoordinateAcrossDepartments(fakeBot({ id: "g1", name: "G1" }), fakeBot({ id: "g2", name: "G2" }), allPolicy)).toBe(false);
    expect(canCoordinateAcrossDepartments(personal, desBot, allPolicy)).toBe(false); // personal bot never bridged

    // Chiefs-only mode (either side being a chief bridges across departments; two non-chiefs do not)
    const chiefsPolicy = writeDepartmentCoordination({ enabled: true, mode: "chiefs" });
    expect(canCoordinateAcrossDepartments(engLead, desLead, chiefsPolicy)).toBe(true);
    expect(canCoordinateAcrossDepartments(engDev, desBot, chiefsPolicy)).toBe(false);
    expect(canCoordinateAcrossDepartments(engLead, engDev, chiefsPolicy)).toBe(true);

    // Specific links only (Engineering <-> Design, not Sales)
    const linkedPolicy = writeDepartmentCoordination({
      enabled: true,
      mode: "all",
      links: [["Design", "Engineering"]],
    });
    expect(departmentsLinked(linkedPolicy, "Engineering", "Design")).toBe(true);
    expect(departmentsLinked(linkedPolicy, "Engineering", "Sales")).toBe(false);
    expect(canCoordinateAcrossDepartments(engDev, desBot, linkedPolicy)).toBe(true);
    expect(canCoordinateAcrossDepartments(engDev, salesBot, linkedPolicy)).toBe(false);
  });

  it("generates departmentDirectoryPrompt with own people and reachable departments", () => {
    writeDepartmentCoordination({ enabled: true, mode: "all", links: [["Engineering", "Design"]] });

    const engBot = fakeBot({ id: "e1", name: "CodeBot", section: "Engineering" });
    const desBot = fakeBot({ id: "d1", name: "FigmaBot", section: "Design" });
    const salesBot = fakeBot({ id: "s1", name: "CrmBot", section: "Sales" });

    const prompt = departmentDirectoryPrompt(engBot, [engBot, desBot], ["Engineering", "Design", "Sales"]);
    expect(prompt, "the saved list is gone from the prompt").not.toContain("Maya");
    expect(prompt).toContain("\n- Design: 1 bot");
    expect(prompt).not.toContain("FigmaBot");
    expect(prompt).not.toContain("Alex");
    expect(prompt).not.toContain("Sales");
    expect(prompt).not.toContain("CrmBot");
    void salesBot;
  });

  it("keeps the own department whole and gives each other one a line: Chief, bot count and Lead", () => {
    writeDepartmentCoordination({ enabled: true, mode: "all" });
    const self = fakeBot({ id: "e1", name: "CodeBot", section: "Engineering" });
    const others = [
      fakeBot({ id: "d1", name: "DesignChief", section: "Design", chiefOfStaff: true, title: "Head of Design" }),
      fakeBot({ id: "d2", name: "FigmaBot", section: "Design", title: "Designer" }),
      fakeBot({ id: "d3", name: "GoneBot", section: "Design", hidden: true }),
    ];

    const prompt = departmentDirectoryPrompt(self, [self, ...others], ["Engineering", "Design"]);
    expect(prompt).toContain("list_bots");
    expect(prompt).toContain("\n- Design: Chief DesignChief; 2 bots\n");
    for (const absent of ["FigmaBot", "Head of Design", "Designer", "Bea"]) expect(prompt).not.toContain(absent);
  });

  it("tells a bot in a group only how many other groups it reaches, and stops counting their bots by department", () => {
    writeDepartmentCoordination({ enabled: true, mode: "all" });
    const sections = ["Engineering", "Design", "Ops"];
    const self = fakeBot({ id: "me", name: "me", section: "Engineering", unitId: "u1" });
    const peers = [
      fakeBot({ id: "same", name: "same", section: "Engineering", unitId: "u1" }), fakeBot({ id: "a", name: "a", section: "Design", unitId: "u2" }),
      fakeBot({ id: "b", name: "b", section: "Design", unitId: "u2" }), fakeBot({ id: "c", name: "c", section: "Ops", unitId: "u3" }),
      fakeBot({ id: "loose", name: "loose", section: "Ops" }), fakeBot({ id: "gone", name: "gone", section: "Ops", unitId: "u4", hidden: true }),
    ];
    const prompt = departmentDirectoryPrompt(self, [self, ...peers], sections);
    expect(prompt.endsWith("\n\nYou can reach 2 other groups; list_bots shows them.")).toBe(true);
    // Design's bots are all in another group: the department says nothing of them, not even that it has none.
    expect(prompt).not.toContain("Design");
    expect(prompt).toContain("\n- Ops: 1 bot");
    expect(departmentDirectoryPrompt(self, [self, peers[1]!], ["Engineering", "Design"]))
      .toBe("\n\nYou can reach 1 other group; list_bots shows it.");
    expect(departmentDirectoryPrompt(fakeBot({ id: "me", name: "me", unitId: "u1" }), [peers[1]!], [])).toBe("\n\nYou can reach 1 other group; list_bots shows it.");
    // With no list_bots to call, nothing sends the bot to it.
    expect(departmentDirectoryPrompt(self, [self, ...peers], sections, false)).not.toContain("other group");
    // A bot in no group reads byte for byte what it read before groups existed.
    const loose = fakeBot({ id: "me", name: "me", section: "Engineering" });
    const ungrouped = peers.map(({ unitId: _unit, ...peer }) => peer as (typeof peers)[number]);
    expect(departmentDirectoryPrompt(loose, [loose, ...peers], sections)).toBe(departmentDirectoryPrompt(loose, [loose, ...ungrouped], sections));
  });

  it("fits ten departments of 25 bots in under 1.5 KB", () => {
    const sections = Array.from({ length: 10 }, (_, d) => `Department ${d + 1}`);
    writeDepartmentCoordination({ enabled: true, mode: "all" });
    const bots = sections.flatMap((section, d) =>
      Array.from({ length: 25 }, (_, b) => fakeBot({ id: `b${d}-${b}`, name: `Bot ${d + 1}-${b + 1}`, title: "Research Analyst", section, chiefOfStaff: b === 0 })));

    const prompt = departmentDirectoryPrompt(bots[1]!, bots, sections);
    expect(prompt).toContain("Department 10: Chief Bot 10-1; 25 bots");
    expect(Buffer.byteLength(prompt, "utf8")).toBeLessThan(1536);
  });

  describe("the people of the bot's group", () => {
    const units = new Map([
      ["sales", { parentId: "all", defaultLevel: "chat" as const, archived: false, name: "Sales" }],
      ["all", { parentId: null, defaultLevel: "chat" as const, archived: false, name: "Company" }],
    ]);
    const names: Record<string, string> = { mia: "Maya Chen", leo: "Leo", olive: "Olive", gone: "Gone" };
    const at = (people: Array<[string, "member" | "responsible"]>) => configureUnitAccess({
      read: () => ({ units, people: new Map([["sales", new Map(people)], ["all", new Map([["olive", "responsible" as const]])]]) }),
      active: () => new Set(["mia", "leo", "olive"]), name: (id) => names[id] ?? null,
    });
    afterEach(() => configureUnitAccess(null));
    const inGroup = fakeBot({ id: "me", name: "me", unitId: "sales" });

    it("names them, the responsible marked, without those of the groups above or who left", () => {
      at([["leo", "member"], ["mia", "responsible"], ["gone", "member"]]);
      expect(departmentDirectoryPrompt(inGroup, [], [])).toBe("\n\nPeople in your group (Sales): Leo, Maya Chen (Lead).");
    });

    it("says nothing for a group with nobody, and leaves a bot with no group exactly as it was", () => {
      at([]);
      expect(departmentDirectoryPrompt(inGroup, [], [])).toBe("");
      writeDepartmentCoordination({ enabled: true, mode: "all" });
      const loose = fakeBot({ id: "me", name: "me", section: "Engineering" }), peer = fakeBot({ id: "d", name: "d", section: "Design" });
      const read = () => departmentDirectoryPrompt(loose, [loose, peer], ["Engineering", "Design"]);
      configureUnitAccess(null);
      const without = read();
      at([["mia", "responsible"]]);
      expect(read()).toBe(without);
    });

    const many = (leads: Array<[string, string, string | null]>) => {
      // [group id, group name, person responsible for it]
      const all = new Map(leads.map(([id, name]) => [id, { parentId: null, defaultLevel: "chat" as const, archived: false, name }]));
      configureUnitAccess({
        read: () => ({ units: new Map([...units, ...all]), people: new Map([["sales", new Map([["mia", "responsible" as const]])], ...leads.map(([id, , who]) => [id, new Map(who ? [[who, "responsible" as const]] : [])] as const)]) }),
        active: () => new Set(["mia", "leo", "olive"]), name: (id) => names[id] ?? null,
      });
      return leads.map(([id]) => fakeBot({ id: `bot-${id}`, name: id, unitId: id }));
    };

    it("says who to hand work to in each other group it reaches, by name of the group", () => {
      const peers = many([["ops", "Ops", "olive"], ["design", "Design", "leo"], ["empty", "Empty", null]]);
      expect(departmentDirectoryPrompt(inGroup, peers, [])).toBe(
        "\n\nPeople in your group (Sales): Maya Chen (Lead).\n\nYou can reach 3 other groups; list_bots shows them. Leads: Leo (Design), Olive (Ops).");
      // With no list_bots to call, neither the count nor the names are said.
      expect(departmentDirectoryPrompt(inGroup, peers, [], false)).toBe("\n\nPeople in your group (Sales): Maya Chen (Lead).");
    });

    it("names the responsible of eight groups at most", () => {
      const peers = many(Array.from({ length: 12 }, (_, n) => [`g${n}`, `G${String(n).padStart(2, "0")}`, "olive"]));
      const line = departmentDirectoryPrompt(inGroup, peers, []);
      expect(line).toContain("You can reach 12 other groups");
      expect(line.match(/Olive \(G\d\d\)/g)).toHaveLength(8);
    });

    it("costs less than the department directory did for the same people", () => {
      const peers = many([["design", "Design", "leo"], ["ops", "Ops", "olive"]]);
      // The same setup before groups: own people, and each other department with its Lead.
      const before = "\n\nDepartment & inter-department directory (user-managed reference):\nPeople in your department (Sales): Maya Chen (Lead).\n"
        + "Other departments you can coordinate with (list_bots gives their bots' names and ids; use coordinate_bots with the exact bot id when work spans departments):\n"
        + "- Design: 1 bot; Lead Leo\n- Ops: 1 bot; Lead Olive";
      const after = departmentDirectoryPrompt(inGroup, peers, []);
      expect([Buffer.byteLength(before), Buffer.byteLength(after)]).toEqual([329, 136]);
    });

    it("costs no more than the department's line did for the same people", () => {
      at([["leo", "member"], ["mia", "responsible"]]);
      const before = "\n\nDepartment & inter-department directory (user-managed reference):\nPeople in your department (Sales): Leo, Maya Chen (Lead).";
      expect([Buffer.byteLength(before), Buffer.byteLength(departmentDirectoryPrompt(inGroup, [], []))]).toEqual([125, 54]);
    });
  });

  it("filters departmentMeta for restricted members", () => {
    const meta: DepartmentMetaSnapshot = {
      defaults: { Engineering: { approvalMode: "ask" }, Finance: { approvalMode: "auto" } },
      coordination: normalizeDepartmentCoordination({
        reach: "chiefs",
        enabled: true,
        mode: "all",
        links: [["Engineering", "Finance"], ["Engineering", "Design"]],
      }),
      ruleFloor: "closed",
    };
    const filtered = filterDepartmentMeta(meta, new Set(["Engineering", "Design"]));
    expect(Object.keys(filtered.defaults ?? {})).toEqual(["Engineering"]);
    expect(filtered.coordination.links).toEqual([["Design", "Engineering"]]);
    expect([filtered.coordination.reach, filtered.ruleFloor], "someone who sees some departments sees the team's rule").toEqual(["chiefs", "closed"]);
  });
});

describe("default groups & cross-department sync groups", () => {
  it("materializes department & team default groups idempotently and syncs members on changes", () => {
    const engChief = fakeBot({ id: "eng-chief", name: "Eng Chief", section: "Engineering", chiefOfStaff: true });
    const engDev = fakeBot({ id: "eng-dev", name: "Eng Dev", section: "Engineering" });
    const desBot = fakeBot({ id: "des-bot", name: "Design Bot", section: "Design" });
    const personal = fakeBot({ id: "my-bot", name: "Personal", defaultBot: { person: "maya@acme.com", at: Date.now() } as BotRecord["defaultBot"] });

    const { store, bots } = makeFakeStore([engChief, engDev, desBot, personal], ["Engineering", "Design"]);
    const deps: DefaultGroupsDeps = { store, roomAudienceConflict: () => null };

    const first = ensureDepartmentDefaultGroup(deps, "Engineering");
    expect("group" in first && first.created).toBe(true);
    if (!("group" in first)) throw new Error("expected group");
    expect(first.group.defaultKind).toBe("department");
    expect(first.group.section).toBe("Engineering");
    expect(first.group.memberIds).toEqual(["eng-chief", "eng-dev"]);
    expect(first.group.defaultResponder).toEqual({ kind: "member", botId: "eng-chief" });

    // Second call returns existing group without recreating
    const second = ensureDepartmentDefaultGroup(deps, "Engineering");
    expect("group" in second && second.created).toBe(false);
    if ("group" in second) expect(second.group.id).toBe(first.group.id);

    // Adding a new bot to Engineering auto-syncs into the default group
    bots.push(fakeBot({ id: "eng-qa", name: "QA Bot", section: "Engineering" }));
    syncExistingDefaultGroups(deps, "Engineering");
    expect(store.group(first.group.id)?.memberIds).toEqual(["eng-chief", "eng-dev", "eng-qa"]);

    // The "Everyone" default group excludes personal bots and includes team bots across departments
    const hub = ensureTeamDefaultGroup(deps);
    expect("group" in hub && hub.created).toBe(true);
    if ("group" in hub) {
      expect(hub.group.defaultKind).toBe("team");
      expect(hub.group.name).toBe("Everyone");
      expect(hub.group.memberIds).toEqual(["eng-chief", "eng-dev", "des-bot", "eng-qa"]);
    }
  });

  it("seats in Everyone only bots everyone can see, whatever a department's bots are shared with", () => {
    const atlas = fakeBot({ id: "atlas", name: "Atlas", section: "Engineering", chiefOfStaff: true, visibility: "everyone" });
    const forge = fakeBot({ id: "forge", name: "Forge", section: "Engineering", visibility: { people: ["theo@acme.com"] } });
    const echo = fakeBot({ id: "echo", name: "Echo", section: "Marketing", visibility: "admins" });
    const quill = fakeBot({ id: "quill", name: "Quill", section: "Marketing", visibility: "admins" });
    const helper = fakeBot({ id: "helper", name: "Helper", section: "Support" });
    const { store } = makeFakeStore([atlas, forge, echo, quill, helper], ["Engineering", "Marketing", "Support"]);
    const hub = ensureTeamDefaultGroup({ store, roomAudienceConflict: () => "never asked" });
    if (!("group" in hub)) throw new Error(hub.error);
    expect(hub.group.memberIds).toEqual(["atlas", "helper"]);
    expect(hub.group.audienceFloor).toBeUndefined();
    expect(hub.group.crossDepartment).toBeFalsy();
    expect(hub.group.defaultResponder).toEqual({ kind: "member", botId: "atlas" });
    const sam = new VisibleSet([atlas, forge, echo, quill, helper] as never, [hub.group] as never, { kind: "member", email: "sam@acme.com" });
    expect(sam.group(hub.group.id)).toBe(true);
  });

  it("is a room for people alone when no bot is everyone's, and everyone still sees it", () => {
    const echo = fakeBot({ id: "echo", name: "Echo", section: "Marketing", visibility: { people: ["mira@acme.com"] } });
    const { store } = makeFakeStore([echo], ["Marketing"]);
    const hub = ensureTeamDefaultGroup({ store, roomAudienceConflict: () => null });
    if (!("group" in hub)) throw new Error(hub.error);
    expect(hub.group.memberIds).toEqual([]);
    expect(hub.group.defaultResponder).toEqual({ kind: "mentions" });
    const other = { ...hub.group, id: "other", defaultKind: undefined };
    const sam = new VisibleSet([echo] as never, [hub.group, other] as never, { kind: "member", email: "sam@acme.com" });
    expect(sam.group(hub.group.id)).toBe(true);
    expect(sam.group("other"), "only Everyone").toBe(false);
  });

  it("never widens an Everyone an older server narrowed: it keeps its audience and threads under another name, and a new Everyone opens", () => {
    const echo = fakeBot({ id: "echo", name: "Echo", section: "Marketing", visibility: { people: ["mira@acme.com"] } });
    const atlas = fakeBot({ id: "atlas", name: "Atlas", section: "Engineering", chiefOfStaff: true });
    const { store } = makeFakeStore([echo, atlas], ["Marketing", "Engineering"]);
    const narrowed = store.createGroup("Everyone", ["echo"], false, undefined, { defaultKind: "team", defaultResponder: { kind: "member", botId: "echo" } });
    const tasks = [{ threadId: narrowed.threadId, title: "Pricing launch", createdAt: 1, updatedAt: 1 }];
    store.patchGroup(narrowed.id, { audienceFloor: { people: ["mira@acme.com"] }, tasks } as never);
    syncExistingDefaultGroups({ store, roomAudienceConflict: () => null });
    const kept = store.group(narrowed.id)!;
    expect(kept).toMatchObject({ name: "Everyone (earlier)", memberIds: ["echo"], audienceFloor: { people: ["mira@acme.com"] }, tasks });
    expect(kept.defaultKind).toBeUndefined();
    const fresh = store.groups.filter((group) => group.defaultKind === "team");
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ name: "Everyone", memberIds: ["atlas"], defaultResponder: { kind: "member", botId: "atlas" } });
    expect(fresh[0]!.audienceFloor).toBeUndefined();
  });

  it("keeps a cross-department Everyone of restricted bots to the people it had, and opens a new Everyone", () => {
    const echo = fakeBot({ id: "echo", name: "Echo", section: "Marketing", visibility: { people: ["mira@acme.com"] } });
    const forge = fakeBot({ id: "forge", name: "Forge", section: "Engineering", visibility: { people: ["theo@acme.com"] } });
    const { store } = makeFakeStore([echo, forge], ["Marketing", "Engineering"]);
    const old = store.createGroup("Everyone", ["echo", "forge"], false, undefined, { defaultKind: "team", crossDepartment: true, defaultResponder: { kind: "member", botId: "echo" } });
    syncExistingDefaultGroups({ store, roomAudienceConflict: () => null });
    expect(store.group(old.id)).toMatchObject({ name: "Everyone (earlier)", memberIds: ["echo", "forge"], crossDepartment: true });
    expect(store.groups.filter((group) => group.defaultKind === "team").map((group) => [group.name, group.memberIds])).toEqual([["Everyone", []]]);
  });

  it("creates cross-department sync groups with mixed audiences only when coordination is enabled", () => {
    const engBot = fakeBot({ id: "eng-1", name: "Eng Bot", section: "Engineering", visibility: { people: ["eng@acme.com"] } });
    const desBot = fakeBot({ id: "des-1", name: "Design Bot", section: "Design", visibility: { people: ["des@acme.com"] } });
    const { store } = makeFakeStore([engBot, desBot], ["Engineering", "Design"]);

    const roomAudienceConflict = (memberIds: string[]) => {
      const coordination = readDepartmentCoordination();
      const members = memberIds.map((id) => store.bot(id)).filter((b): b is BotRecord => Boolean(b));
      for (const a of members) {
        const bad = members.find((b) => b.id !== a.id && !sameAudience(a.visibility, b.visibility) && !canCoordinateAcrossDepartments(a, b, coordination));
        if (bad) return "Bots in one room must be visible to the same people.";
      }
      return null;
    };

    const deps: DefaultGroupsDeps = { store, roomAudienceConflict };

    // Blocked while coordination is off
    const blocked = createCrossDepartmentGroup(deps, { sections: ["Engineering", "Design"] });
    expect("error" in blocked).toBe(true);

    // Allowed once inter-department coordination is enabled
    writeDepartmentCoordination({ enabled: true, mode: "all" });
    const created = createCrossDepartmentGroup(deps, { sections: ["Engineering", "Design"] });
    expect("group" in created).toBe(true);
    if ("group" in created) {
      expect(created.group.crossDepartment).toBe(true);
      expect(created.group.name).toBe("Engineering ↔ Design");
      expect(created.group.memberIds).toEqual(["eng-1", "des-1"]);
    }
  });
});

describe("cross-department visibility & SSE frame filtering", () => {
  it("allows a member to see a crossDepartment room if they can see at least one bot in it, while keeping normal rooms strict", () => {
    const bots = [
      { id: "eng-1", threadId: "tb-eng-1", section: "Engineering", visibility: { people: ["eng@acme.com"] } },
      { id: "des-1", threadId: "tb-des-1", section: "Design", visibility: { people: ["des@acme.com"] } },
    ];
    const groups = [
      { id: "strict-room", threadId: "t-strict", memberIds: ["eng-1", "des-1"], crossDepartment: false },
      { id: "sync-room", threadId: "t-sync", memberIds: ["eng-1", "des-1"], crossDepartment: true },
    ];
    const engVisible = new VisibleSet(bots, groups, { kind: "member", email: "eng@acme.com" });
    expect(engVisible.group("strict-room")).toBe(false);
    expect(engVisible.group("sync-room")).toBe(true);

    const outsiderVisible = new VisibleSet(bots, groups, { kind: "member", email: "outsider@acme.com" });
    expect(outsiderVisible.group("sync-room")).toBe(false);

    // departmentMeta SSE frame only exposes visible sections to restricted member
    const meta = readDepartmentMeta();
    const frame = frameForMember(
      {
        kind: "departmentMeta",
        departmentMeta: {
          ...meta,
          defaults: { Engineering: { approvalMode: "ask" }, Design: { approvalMode: "auto" } },
        },
      },
      { visible: engVisible, webhook: () => undefined, freshBot: () => undefined, freshGroup: () => undefined },
      { bots: new Set(), groups: new Set() },
    );
    expect(frame?.kind).toBe("departmentMeta");
    const filteredMeta = frame?.departmentMeta as DepartmentMetaSnapshot | undefined;
    expect(Object.keys(filteredMeta?.defaults ?? {}), "a department named only by its defaults is filtered too").toEqual(["Engineering"]);
  });
});
