import { configureUnitAccess } from "./unit-access.ts";
import { rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { VisibleSet } from "./bot-visibility.ts";
import {
  ensureTeamDefaultGroup,
  syncExistingDefaultGroups,
  type DefaultGroupsDeps,
} from "./default-groups.ts";
import {
  departmentDirectoryPrompt,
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

describe("the department directory", () => {
  it("generates departmentDirectoryPrompt with own people and reachable departments", () => {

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
    const self = fakeBot({ id: "e1", name: "CodeBot", section: "Engineering" });
    const others = [
      fakeBot({ id: "d1", name: "DesignChief", section: "Design", chiefOfStaff: true, title: "Head of Design" }),
      fakeBot({ id: "d2", name: "FigmaBot", section: "Design", title: "Designer" }),
      fakeBot({ id: "d3", name: "GoneBot", section: "Design", hidden: true }),
    ];

    const prompt = departmentDirectoryPrompt(self, [self, ...others], ["Engineering", "Design"]);
    expect(prompt).toContain("list_bots");
    expect(prompt).toMatch(/\n- Design: Chief DesignChief; 2 bots$/);
    for (const absent of ["FigmaBot", "Head of Design", "Designer", "Bea"]) expect(prompt).not.toContain(absent);
  });

  it("tells a bot in a group only how many other groups it reaches, and stops counting their bots by department", () => {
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

});

describe("default groups", () => {
  it("leaves a department's room made earlier as an ordinary room: nobody is seated or unseated as the department changes", () => {
    const { store, bots } = makeFakeStore([fakeBot({ id: "eng-dev", name: "Eng Dev", section: "Engineering" })], ["Engineering"]);
    const deps: DefaultGroupsDeps = { store, roomAudienceConflict: () => null };
    const room = store.createGroup("Engineering", ["eng-dev"], false, "Engineering", { defaultKind: "department" as GroupRecord["defaultKind"] });
    bots.push(fakeBot({ id: "eng-qa", name: "QA Bot", section: "Engineering" }));
    syncExistingDefaultGroups(deps);
    expect(store.group(room.id)?.memberIds).toEqual(["eng-dev"]);
  });

  it("makes Everyone of the team's bots, never a personal one, and seats the ones made later", () => {
    const engDev = fakeBot({ id: "eng-dev", name: "Eng Dev", section: "Engineering" });
    const personal = fakeBot({ id: "my-bot", name: "Personal", defaultBot: { person: "maya@acme.com", at: Date.now() } as BotRecord["defaultBot"] });
    const { store, bots } = makeFakeStore([engDev, personal], ["Engineering"]);
    const deps: DefaultGroupsDeps = { store, roomAudienceConflict: () => null };
    const hub = ensureTeamDefaultGroup(deps);
    if (!("group" in hub)) throw new Error("expected group");
    expect(hub.group).toMatchObject({ defaultKind: "team", name: "Everyone", memberIds: ["eng-dev"] });
    bots.push(fakeBot({ id: "des-bot", name: "Design Bot", section: "Design" }));
    syncExistingDefaultGroups(deps);
    expect(store.group(hub.group.id)?.memberIds).toEqual(["eng-dev", "des-bot"]);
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


});
