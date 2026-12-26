// What a department's Chief of Staff did, and who does it once there is none (2026-12-13-11, R6). One case per item; the
// list only grows. While the Chief exists it keeps precedence, so each case runs a team with no Chief in it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { chiefTidies } from "./chief-of-staff.ts";
import { defaultResponderFor, teamWideBots } from "./default-groups.ts";
import { selectGroupGoalCoordinator } from "./group-goal-run.ts";
import { memberBot } from "./bot-visibility.ts";
import { createTeammatePrompts } from "./host/teammate-prompts.ts";
import { proactiveOwner, readServerOwnerWith } from "./host/proactive-owner.ts";
import { createBotPackageExport } from "./package-export.ts";
import { configureUnitAccess } from "./unit-access.ts";
import { setupChangeCovered } from "./peer-roster.ts";
import { everyoneNote, leadIds, managesSetup } from "./unit-chief.ts";
import { sameNameRefusal } from "./same-name-mentions.ts";
import { suggestionBasis } from "./setup-suggestions.ts";

const bot = (id: string, unitId?: string) => ({ id, name: id.toUpperCase(), unitId });
const boss = bot("boss", "company"), lead = bot("lead", "sales"), clerk = bot("clerk", "sales"), field = bot("field", "field"), ops = bot("ops", "ops"), loose = bot("loose");
const node = (parentId: string | null) => ({ parentId, defaultLevel: "chat" as const, archived: false, name: "g" });
beforeAll(() => configureUnitAccess({
  read: () => ({
    units: new Map([["company", node(null)], ["sales", node("company")], ["field", node("sales")], ["ops", node("company")]]),
    people: new Map(), coordinators: new Map([["company", "boss"], ["sales", "lead"], ["ops", "ops"]]),
  }),
  active: () => new Set(),
}));
afterAll(() => configureUnitAccess(null));

describe("closing a thread one teammate opened on another", () => {
  const opened = { openedBy: { botId: "x", name: "X", at: 1 } } as never;

  it("is the group coordinator's over its branch, and nobody's outside it", () => {
    expect(chiefTidies(lead, opened, clerk, field)).toBe(true);
    expect([chiefTidies(lead, opened, ops, field), chiefTidies(lead, opened, clerk, loose), chiefTidies(clerk, opened, lead, field)]).toEqual([false, false, false]);
  });
});

describe("who leads a team goal run when the room names nobody", () => {
  const lead2 = (members: ReturnType<typeof bot>[]) => selectGroupGoalCoordinator(members, { kind: "mentions" })?.id;

  it("is the coordinator of the group the room's bots share, else the first member", () => {
    expect([lead2([clerk, lead, field]), lead2([clerk, ops, boss]), lead2([clerk, loose, boss])]).toEqual(["lead", "boss", "clerk"]);
  });
});

describe("who sits in Everyone past eight bots", () => {
  it("is the coordinators where there is no Chief", () => {
    const many = [boss, lead, clerk, field, ops, loose, bot("m1", "ops"), bot("m2", "ops"), bot("m3", "ops")].map((one) => ({ ...one, visibility: "everyone" }));
    expect(teamWideBots({ bots: many } as never).map((one) => one.id)).toEqual(["boss", "lead", "ops"]);
  });
});

describe("an @everyone line sent to one bot", () => {
  it("says to that bot, in the turn's own text, that it decides who it concerns", () => {
    const note = (who: object, text = "@everyone status?") => everyoneNote(who as never, text);
    expect([note(lead), note({ id: "mine", defaultBot: {} })].map((line) => line.includes("decide who it concerns"))).toEqual([true, true]);
    // A bot that leads nothing only answers for itself.
    expect([note(clerk), note(lead, "status?")]).toEqual(["", ""]);
  });
});

describe("the coordinators over a bot", () => {
  it("are listed nearest first, its own included", () => {
    expect([leadIds("field"), leadIds("company"), leadIds(undefined)]).toEqual([["lead", "boss"], ["boss"], []]);
  });
});

describe("the leader a shared template names", () => {
  const member = (id: string, unitId: string) => ({ ...bot(id, unitId), title: "Worker", description: "Works", soul: "Work.\n", color: "blue", modelSelection: { instanceId: "x", model: "y" } }) as never;

  it("is the coordinator of the group exported", () => {
    const made = createBotPackageExport({ name: "Sales", authorName: "Ada", bots: [member("clerk", "sales"), member("lead", "sales")], skillsByBot: new Map(), routines: [], groups: [] } as never);
    const leader = made.package.chiefOfStaff;
    expect(made.package.agents.find((agent) => agent.key === leader)?.name).toBe("LEAD");
  });
});

describe("the watch over the day", () => {
  afterAll(() => readServerOwnerWith(null));
  const store = (...bots: object[]) => ({ bots }) as never;

  it("is the server owner's DmzBot where the place has neither a DmzBot nor a Chief", () => {
    readServerOwnerWith(() => "p_owner");
    const theirs = { id: "a", defaultBot: { person: "p_other" } }, owners = { id: "b", defaultBot: { person: "p_owner" } };
    expect(proactiveOwner(store(theirs, owners))?.id).toBe("b");
    expect(proactiveOwner(store(theirs))).toBeNull();
    expect(proactiveOwner(store(owners, { id: "place", defaultBot: {} }))?.id).toBe("place");
  });
});

describe("a person's copy of a bot", () => {
  it("names no bot but the coordinators over it", () => {
    const visible = {
      everything: false, member: true, filtersThreads: true, thread: () => true, ownTask: (task: unknown) => task,
      level: () => "chat", groupOf: () => "field", leadsOf: (unitId: string) => leadIds(unitId), responsibleFor: () => false, reads: () => true,
      departmentShared: () => false, departmentPlusPeople: () => false,
    } as never;
    const copy = memberBot({ ...field, tasks: [] }, visible) as { leadIds?: string[] };
    // Not the coordinator of a sibling branch, nor any teammate.
    expect(copy.leadIds).toEqual(["lead", "boss"]);
    expect(JSON.stringify(copy)).not.toMatch(/"(clerk|ops|loose)"/);
  });
});

// R6c, block B: the server and the screens no longer read the Chief field, so a bot that still carries it is a plain bot.
const stale = (id: string, unitId?: string) => ({ ...bot(id, unitId), chiefOfStaff: true });

describe("who answers in Everyone", () => {
  it("is the coordinator over the seated bots, else the first one there is", () => {
    const answers = (...bots: ReturnType<typeof bot>[]) => defaultResponderFor(bots as never);
    expect(answers(stale("clerk", "sales"), lead, field)).toEqual({ kind: "member", botId: "lead" });
    expect(answers(clerk, ops, boss)).toEqual({ kind: "member", botId: "boss" });
    expect(answers(loose, ops)).toEqual({ kind: "member", botId: "ops" });
    expect(answers(stale("loose"), bot("other"))).toEqual({ kind: "auto" });
  });
});

describe("a goal run or a room that opens with a former Chief among its members", () => {
  const members = [stale("clerk", "sales"), lead];

  it("is led by the coordinator", () => {
    expect(selectGroupGoalCoordinator(members, { kind: "mentions" })?.id).toBe("lead");
  });
});

describe("the role that tells two bots of one name apart", () => {
  it("says which one coordinates its group", () => {
    const twins = [{ ...bot("lead", "sales"), name: "Quill" }, { ...stale("clerk", "sales"), name: "Quill" }];
    expect(sameNameRefusal("@Quill go", twins, undefined, undefined)).toContain("Quill, Coordinator and Quill");
  });
});

describe("what other bots here are for", () => {
  it("leaves the coordinators out, whose job is the others'", () => {
    const made = (id: string, unitId: string | undefined, title: string) => ({ ...bot(id, unitId), title });
    const bots = [made("lead", "sales", "Leads"), made("clerk", "sales", "Invoices"), { ...made("loose", undefined, "Mail"), chiefOfStaff: true }];
    expect(suggestionBasis(bots[1] as never, { bots: bots as never, shared: false, languageCode: "en", canBrowse: false }).otherJobs).toEqual(["Mail"]);
  });
});

describe("a former Chief where the place has no DmzBot", () => {
  afterAll(() => readServerOwnerWith(null));

  it("is not who watches over the day", () => {
    readServerOwnerWith(null);
    expect(proactiveOwner({ bots: [stale("loose")] } as never)).toBeNull();
  });
});

describe("setting up a bot of the branch that other people are shown", () => {
  const shown = { visibility: { people: ["ada@example.test"] } };
  const rule = () => false;
  const coordinator = { ...lead, visibility: { people: ["bo@example.test"] } };

  it("is the coordinator's, and only ever on the person's card", () => {
    const target = { ...field, ...shown };
    expect(managesSetup(coordinator, target, rule)).toBe(true);
    expect(setupChangeCovered(coordinator, target)).toBe(false);
    // Even where everyone who sees the coordinator also sees the bot: it is still another audience.
    expect(setupChangeCovered(coordinator, { ...field, visibility: "everyone" })).toBe(false);
    expect(setupChangeCovered(coordinator, { ...field, visibility: coordinator.visibility })).toBe(true);
  });

  it("is refused outside the branch, on a person's own DmzBot and on an archived bot", () => {
    for (const target of [{ ...ops, ...shown }, { ...field, ...shown, defaultBot: { person: "p_ada" } }, { ...field, ...shown, hidden: true }]) {
      expect(managesSetup(coordinator, target, rule), target.id).toBe(false);
    }
    // A bot that coordinates nothing gets none of this.
    expect(managesSetup(clerk, { ...field, ...shown }, rule)).toBe(false);
  });
});

describe("answering for the person what a teammate waits on", () => {
  const listed = (who: ReturnType<typeof bot>) => {
    const bots = [lead, clerk, field, ops, loose];
    let managed: string[] = [];
    const prompts = createTeammatePrompts({
      store: { bots, bot: () => undefined } as never, outstandingDirect: () => [], openPersonCard: () => undefined, queuedStatus: () => "",
      isUnattended: () => false, fullAccess: () => false, startedOutside: () => false, confined: () => false,
      asksActingPerson: () => () => true, readableFrom: () => () => true,
      waitingForPerson: (_chief, teammates) => { managed = teammates.map((one) => one.id); return []; },
    });
    return { acts: prompts.actsForPerson(who as never, "t"), note: prompts.questions(who as never, "t"), managed };
  };

  it("is the coordinator's over its branch, and nobody's who leads nothing", () => {
    expect(listed(lead)).toEqual({ acts: true, note: "", managed: ["clerk", "field"] });
    expect(listed(clerk)).toEqual({ acts: false, note: "", managed: [] });
  });
});
