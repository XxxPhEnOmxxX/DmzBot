import { describe, expect, it } from "vitest";
import { ONLY_THE_PERSON } from "../cloud-lending.ts";
import { createCloudLendingTurns } from "./cloud-lending-turns.ts";

const OWNER = "p_owner";
const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const own = { id: "m1", role: "user", sender: { id: OWNER } };

function lending({ lines = [own] as Record<string, unknown>[], room = false, team = null as string | null, starter = undefined as string | undefined, openedBy = undefined as object | undefined,
  request = { messageId: "m1", generations: new Set(["g1"]) } as { messageId?: string; generations: Set<string>; origin?: unknown; automation?: string; checkBack?: { id: string; ownerLine: string } } } = {}) {
  let opened = openedBy;
  const host = createCloudLendingTurns({
    store: {
      groupByThread: () => (room ? { threadId: "t1" } : undefined),
      messagesFor: () => lines,
      botByThread: () => ({ id: "b1" }),
      taskByThread: () => ({ threadId: "t1", ...(opened ? { openedBy: opened } : {}) }),
      setTaskOpenedBy: (_botId: string, _threadId: string, next: object) => { opened = next; return null; },
    } as never,
    cloudHome: true, team,
    directRequest: () => request as never,
    threadStarter: () => starter,
    ownerPerson: (person) => person === OWNER,
    cardAnswerer: () => undefined,
    activeRoutineRun: () => null,
    ownerStartedRun: () => false,
    routineRunIsOwners: () => false,
    routines: () => null,
    routineAuthors: null,
    lentPlatform: () => "darwin",
  });
  if (room) host.roomTurnStarted("g1", { requestMessageId: "m1", cancelled: false } as never);
  return { host, opened: () => opened };
}

const handedIn = { id: "m1", role: "user", peerAsk: { botId: "b2" } };
const webhookPost = { id: "w1", role: "bot", webhookPost: true };

describe("handing the lent computer on (server/host/cloud-lending-turns.ts)", () => {
  const proven = { kind: "user" as const, request: "Tidy Downloads", person: OWNER, lends: true as const };
  const handedTurn = { messageId: undefined, generations: new Set(["g1"]), origin: proven };
  it("a turn answering the owner's own clean line may hand it on; a card, a guest or a locked bot may not", () => {
    expect(lending().host.handsOnLending(turn)).toBe(true);
    expect(lending({ lines: [{ id: "m1", role: "user", sender: { id: "p_guest" } }] }).host.handsOnLending(turn)).toBe(false);
    expect(lending({ lines: [own, { id: "g1", role: "user", sender: { id: "p_guest" } }] }).host.handsOnLending(turn)).toBe(false);
  });
  it("work already handed on that way may hand it on again; a routine's or webhook's run, a room or a Cloud team never can", () => {
    expect(lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn }).host.handsOnLending(turn)).toBe(true);
    expect(lending({ request: { messageId: "m1", generations: new Set(["g1"]), automation: "schedule" } }).host.handsOnLending(turn)).toBe(false);
    expect(lending({ room: true }).host.handsOnLending(turn)).toBe(false);
    expect(lending({ team: "Acme" }).host.handsOnLending(turn)).toBe(false);
  });
  it("a thread a turn like that opened passes the opened-by-a-bot gate; anyone else's opening still shuts it", () => {
    const opened = { botId: "b2", name: "Two", at: 1 };
    expect(lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy: { ...opened, forOwner: true } }).host.cloudLendingRefusal(turn)).toBeNull();
    expect(lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy: opened }).host.cloudLendingRefusal(turn)).toBe("someone-else");
  });
  it("what a hand-off gets stops at the computer: the owner's phones take the owner's own conversation", () => {
    const openedBy = { botId: "b2", name: "Two", at: 1, forOwner: true };
    const handed = lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy }).host;
    expect(handed.cloudLendingRefusal(turn)).toBeNull();
    expect(handed.cloudOwnTurnRefusal(turn)).toBe("unproven");
    expect(lending().host.cloudOwnTurnRefusal(turn)).toBeNull();
  });
  it("a hand-in from a turn that couldn't hand it on clears the record for good, and an unproven thread stays unproven", () => {
    const openedBy = { botId: "b2", name: "Two", at: 1, forOwner: true };
    const world = lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy });
    world.host.handedInUnproven("t1");
    expect(world.opened()).toEqual({ botId: "b2", name: "Two", at: 1 });
    expect(world.host.cloudLendingRefusal(turn)).toBe("someone-else");
    const none = lending({ openedBy: { botId: "b2", name: "Two", at: 1 } });
    none.host.handedInUnproven("t1");
    expect(none.opened()).toEqual({ botId: "b2", name: "Two", at: 1 });
  });
});

describe("what a turn hears when it can't use the lent Mac (server/host/cloud-lending-turns.ts)", () => {
  it("a turn every gate allows hears nothing", () => {
    const { host } = lending();
    expect(host.cloudLendingRefusal(turn)).toBeNull();
    expect(host.cloudLendingRefusalNotice(turn)).toBeNull();
    expect(host.cloudLendingRefusalForBot(turn)).toBeNull();
  });
  it("his own line in a webhook's thread is told a webhook posted there, not that someone else wrote", () => {
    const { host } = lending({ lines: [own, webhookPost] });
    expect(host.cloudLendingRefusal(turn)).toBe("someone-else");
    expect(host.cloudLendingRefusalNotice(turn)).toBe("A webhook or a routine you didn't write posted in this conversation, so it can't use your Mac. Start a new conversation with this bot to use it.");
  });
  it("his own line in a conversation a bot opened is refused, and told so; the same judge keeps it out of what feeds memory", () => {
    const { host } = lending({ openedBy: { botId: "b2", name: "CoS", kind: "work", at: 1 } });
    expect(host.cloudBotOpened("t1")).toBe(true);
    expect(host.cloudLendingRefusal(turn)).toBe("someone-else");
    expect(host.cloudLendingRefusalNotice(turn)).toBe("A bot opened this conversation, so it can't use your Mac. Start a new conversation with this bot to use it.");
    expect(host.cloudLendingView(turn)).toBe(false);
    expect(lending().host.cloudBotOpened("t1")).toBe(false);
  });
  it("another person's line still says so", () => {
    const { host } = lending({ lines: [own, { id: "m2", role: "user", sender: { id: "p_other", name: "Other" } }, webhookPost] });
    expect(host.cloudLendingRefusalNotice(turn)).toContain("Someone else wrote in this conversation");
  });
  it("a refused call tells the bot to stop; the person's words stay apart", () => {
    const { host } = lending({ lines: [handedIn] });
    const notice = host.cloudLendingRefusalNotice(turn)!;
    expect(notice).not.toContain(ONLY_THE_PERSON);
    expect(host.cloudLendingRefusalForBot(turn)).toBe(`${notice} ${ONLY_THE_PERSON}`);
    expect(ONLY_THE_PERSON).toMatch(/end your turn/u);
    expect(ONLY_THE_PERSON).toMatch(/a conversation you open yourself/u);
    expect(ONLY_THE_PERSON).toMatch(/another bot/u);
  });
  it("on a team the bots have a computer to use, so nothing tells them to stop", () => {
    const { host } = lending({ team: "Acme", lines: [handedIn] });
    expect(host.cloudLendingRefusalForBot(turn)).toBe("Acme's bots never use anyone's own computer; they use Acme's cloud computer.");
  });
});

describe("a routine someone else changed (email 1a1bca40)", () => {
  const routinePrompt = { id: "m1", role: "user", automation: { routineId: "r1" } };
  function routineRun({ trigger = "schedule" as "schedule" | "manual" | "webhook" | "startup", ownerStarted = false, ownerAuthored = false } = {}) {
    const run = { id: "run1", routineId: "r1", threadId: "t1", triggerSource: trigger };
    return createCloudLendingTurns({
      store: {
        groupByThread: () => undefined,
        messagesFor: () => [routinePrompt],
        botByThread: () => ({ id: "b1" }),
        taskByThread: () => ({ threadId: "t1", routineRunId: "run1" }),
      } as never,
      cloudHome: true,
      directRequest: () => ({ messageId: "m1", generations: new Set(["g1"]), automation: trigger }),
      threadStarter: () => undefined,
      ownerPerson: (person) => person === OWNER,
      cardAnswerer: () => undefined,
      activeRoutineRun: () => run as never,
      ownerStartedRun: () => ownerStarted,
      routineRunIsOwners: () => ownerAuthored,
      routines: () => ({ listRoutines: () => [{ id: "r1", name: "Morning inbox" }] }) as never,
      routineAuthors: { authored: () => ownerAuthored },
      lentPlatform: () => "darwin",
    });
  }
  const changed = "\"Morning inbox\" can't use your Mac because it isn't confirmed as yours: it was last changed or made outside your own chats. Open it and save it to make it yours again.";

  it("its scheduled run is told, by name, how to make it theirs again", () => {
    const host = routineRun();
    expect(host.cloudLendingRefusal(turn)).toBe("not-owner");
    expect(host.cloudLendingRefusalNotice(turn)).toBe(changed);
    expect(host.cloudLendingRefusalForBot(turn)).toBe(`${changed} ${ONLY_THE_PERSON}`);
    expect(routineRun({ trigger: "startup" }).cloudLendingRefusalNotice(turn)).toBe(changed);
    expect(routineRun({ trigger: "manual", ownerStarted: true }).cloudLendingRefusalNotice(turn)).toBe(changed);
  });
  it("the owner's own routine still runs, and every other refusal keeps its words", () => {
    expect(routineRun({ ownerAuthored: true }).cloudLendingRefusalNotice(turn)).toBeNull();
    for (const host of [routineRun({ trigger: "webhook" }), routineRun({ trigger: "manual" })]) {
      expect(host.cloudLendingRefusalNotice(turn)).not.toBeNull();
      expect(host.cloudLendingRefusalNotice(turn)).not.toContain("isn't confirmed as yours");
    }
  });
});

describe("a routine's lines read one by one (server/host/cloud-lending-turns.ts)", () => {
  const lines = Array.from({ length: 5_000 }, (_, at) => ({ id: `l${at}`, role: "bot", automation: { routineId: at % 2 ? "r1" : "r2" } }));
  function reader(manager: (counts: { list: number; held: number }) => object, authored: (id: string) => boolean = (id) => id === "r1" || id === "r2") {
    const counts = { list: 0, held: 0, asked: 0 };
    const host = createCloudLendingTurns({
      store: { groupByThread: () => undefined, messagesFor: () => lines, botByThread: () => ({ id: "b1" }), taskByThread: () => ({ threadId: "t1" }), setTaskOpenedBy: () => null } as never,
      cloudHome: true, team: null, directRequest: () => undefined as never, threadStarter: () => undefined, ownerPerson: () => true, cardAnswerer: () => undefined,
      activeRoutineRun: () => null, ownerStartedRun: () => false, routineRunIsOwners: () => false,
      routines: () => manager(counts) as never,
      routineAuthors: { authored: (id: string) => { counts.asked += 1; return authored(id); } } as never,
      lentPlatform: () => "darwin",
    });
    return { host, counts };
  }
  const routinesOf = (ids: string[]) => ids.map((id) => ({ id, name: id }));

  it("reads the held routine for each line and never lists every routine with its health", () => {
    const { host, counts } = reader((count) => ({
      listRoutines: () => { count.list += 1; return routinesOf(["r1", "r2"]); },
      routineHeld: (id: string) => { count.held += 1; return routinesOf(["r1", "r2"]).find((routine) => routine.id === id); },
    }));
    expect(lines.some((line) => host.cloudReportFromOthers(line as never))).toBe(false);
    expect(counts).toEqual({ list: 0, held: 5_000, asked: 5_000 });
  });

  it("keeps nothing between lines: a routine removed or changed by someone else is theirs on the very next line", () => {
    let held = ["r1", "r2"], mine = true;
    const { host } = reader(() => ({ listRoutines: () => routinesOf(held), routineHeld: (id: string) => routinesOf(held).find((routine) => routine.id === id) }), () => mine);
    expect(host.cloudReportFromOthers(lines[1] as never)).toBe(false);
    mine = false;
    expect(host.cloudReportFromOthers(lines[1] as never)).toBe(true);
    mine = true; held = ["r2"];
    expect(host.cloudReportFromOthers(lines[1] as never)).toBe(true);
    held = ["r1", "r2"];
    expect(host.cloudReportFromOthers(lines[1] as never)).toBe(false);
  });

  it("a manager that cannot give one routine is listed, as before", () => {
    const { host, counts } = reader((count) => ({ listRoutines: () => { count.list += 1; return routinesOf(["r1", "r2"]); } }));
    expect(lines.slice(0, 10).some((line) => host.cloudReportFromOthers(line as never))).toBe(false);
    expect(counts.list).toBe(10);
  });

  it("an outside event's run, a webhook's post and a routine nobody holds are never the owner's", () => {
    const { host } = reader(() => ({ listRoutines: () => routinesOf(["r1"]), routineHeld: (id: string) => routinesOf(["r1"]).find((routine) => routine.id === id) }));
    expect(host.cloudReportFromOthers({ id: "w", role: "bot", webhookPost: true } as never)).toBe(true);
    expect(host.cloudReportFromOthers({ id: "x", role: "bot", automation: { routineId: "gone" } } as never)).toBe(true);
    expect(host.cloudReportFromOthers({ id: "y", role: "user" } as never)).toBe(false);
  });
});
