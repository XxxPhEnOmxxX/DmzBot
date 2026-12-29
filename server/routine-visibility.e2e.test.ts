// Who sees the name, instructions and schedule of each kind of automation on a server, over the real routes and the
// model's own context: the room rule and the bot tools' (2026-12-24-33) and ADR 0027's three levels (2026-12-13-10).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { personKeyOf } from "./person-key.ts";
import { seedFixturePerson, type FixturePerson } from "./testing/server-fixture.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";
import { openSse } from "./testing/sse.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const KINDS = ["CHAT", "SCREEN", "SCREENPRIVATE", "ROOMBORN", "GOALOPEN", "GOALCLOSED", "HOOK", "HOOKCLOSED", "APP"] as const;
type Kind = (typeof KINDS)[number];
const nameOf = (kind: Kind) => `NAME-${kind}-END`;
const promptOf = (kind: Kind) => `PROMPT-${kind}-END`;

/** The kinds whose name a text carries, and whose instructions it carries. */
const named = (text: string) => KINDS.filter((kind) => text.includes(nameOf(kind)));
const prompted = (text: string) => KINDS.filter((kind) => text.includes(promptOf(kind)));

describe.skipIf(process.platform === "win32")("who sees each kind of automation on a server today", () => {
  let fixture: RestartableServer;
  let botId = "";
  let author: FixturePerson;
  let other: FixturePerson;
  let managerWriter: FixturePerson;
  let manager: FixturePerson;
  let admin: FixturePerson;
  let outsider: FixturePerson;
  /** May make webhooks and has the bot, but is not in the closed room. */
  let webhookWriter: FixturePerson;
  let openRoom: { id: string; threadId: string };
  let closedRoom: { id: string; threadId: string };
  const chats = new Map<FixturePerson, string>();

  const ok = async (who: FixturePerson | null, method: string, path: string, body?: unknown) => {
    const response = who ? await who.api(method, path, body) : await fixture.api(method, path, body);
    expect(response.status, `${method} ${path} ${JSON.stringify(response.body)}`).toBeLessThan(300);
    return response.body;
  };
  const evidence = (): Array<{ botId: string; threadId: string; system: string; evidence: any[] }> => {
    const file = `${fixture.planPath}.evidence.jsonl`;
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  };
  const until = async (ready: () => Promise<boolean>, what: string) => {
    const deadline = Date.now() + 30_000;
    while (!(await ready())) {
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}; see ${fixture.logPath}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  /** One turn of the bot, asked by this person in this conversation, running the scripted tool steps. */
  const turn = async (who: FixturePerson, path: string, threadId: string, steps: unknown[] = []) => {
    writeFileSync(fixture.planPath, JSON.stringify({ [botId]: { steps, reply: "Done." } }));
    const before = evidence().length;
    await ok(who, "POST", `${path}/messages`, { text: "Go ahead.", threadId });
    await until(async () => evidence().slice(before).some((entry) => entry.botId === botId), "the bot's turn");
    await until(async () => {
      const state = await ok(who, "GET", "/api/bots?messages=0");
      return state.bots.find((bot: any) => bot.id === botId)?.busy !== true && !state.groups.some((group: any) => group.busyBotId);
    }, "the turn's end");
    return evidence().slice(before).find((entry) => entry.botId === botId)!;
  };
  const botTurn = (who: FixturePerson, steps: unknown[] = []) => turn(who, `/api/bots/${botId}`, chats.get(who)!, steps);
  const create = (name: string, args: Record<string, unknown>) => ({ tool: "trigger", arguments: { action: "create", ...args, name } });
  const interval = { when: "schedule", schedule: { type: "interval", everyMinutes: 600 } };
  const toolText = (entry: { evidence: any[] }, tool: string) => entry.evidence.filter((row) => row.step?.tool === tool)
    .map((row) => (row.response.result?.content ?? []).map((part: any) => part.text ?? "").join("\n")).join("\n");

  beforeAll(async () => {
    fixture = await launchRestartableServer({ scripted: true });
    const person = (name: string, input: Parameters<typeof seedFixturePerson>[2]) =>
      seedFixturePerson(fixture.dataDir, fixture.url, { email: `${name}@acme.test`, name, ...input });
    author = person("ana", { permissions: ["routines.create", "rooms.create"] });
    other = person("bruno", { permissions: ["routines.create"] });
    // Webhooks and app events need bots.manage today, so their author is a manager.
    managerWriter = person("wanda", { permissions: ["bots.manage", "webhooks.create", "routines.create"] });
    manager = person("marta", { permissions: ["bots.manage"] });
    admin = person("adele", { profile: "admin" });
    outsider = person("caio", { permissions: ["routines.create"] });
    webhookWriter = person("nina", { permissions: ["bots.manage", "webhooks.create", "routines.create"] });

    const made = async (name: string) => (await ok(null, "POST", "/api/bots", withOnly({ name, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } }, "automations", "pages"))).bot.id as string;
    botId = await made("Helper");
    const secretBot = await made("Restricted");
    const share = (id: string, people: FixturePerson[]) => ok(null, "PUT", `/api/bots/${id}/access`,
      { everyone: "none", people: Object.fromEntries(people.map((one) => [personKeyOf(one.person.id), "chat"])) });
    await share(botId, [author, other, managerWriter, webhookWriter]);
    await share(secretBot, [author, other, managerWriter, webhookWriter]);

    const room = async (name: string, memberIds: string[]) => (await ok(null, "POST", "/api/groups", { name, memberIds })).group;
    openRoom = await room("Open room", [botId]);
    closedRoom = await room("Closed room", [botId, secretBot]);
    // The other person loses the second bot, and with it the room: a room opens to who may see every bot in it.
    await share(secretBot, [author, managerWriter]);
    const seenByOther = (await ok(other, "GET", "/api/bots?messages=0")).groups.map((group: any) => group.id);
    expect(seenByOther).toEqual([openRoom.id]);

    for (const one of [author, other, managerWriter]) {
      chats.set(one, (await ok(one, "POST", `/api/bots/${botId}/tasks`, { title: `${one.person.name} chat` })).task.threadId);
    }

    // Born in a private conversation and born in a room: the bot's own tool, as a person asks for it.
    await botTurn(author, [create(nameOf("CHAT"), { ...interval, instructions: promptOf("CHAT") })]);
    await turn(author, `/api/groups/${closedRoom.id}`, closedRoom.threadId, [create(nameOf("ROOMBORN"), { ...interval, instructions: promptOf("ROOMBORN") })]);

    const later = { type: "once", at: Date.now() + 30 * 86_400_000 };
    const routine = (kind: Kind, extra: Record<string, unknown> = {}) => ok(author, "POST", "/api/routines",
      { name: nameOf(kind), prompt: promptOf(kind), botId, runOn: "computer", schedule: later, ...extra });
    await routine("SCREEN");
    await routine("SCREENPRIVATE", { resultsThreadId: chats.get(author) });
    await routine("GOALOPEN", { target: "room-goal", groupId: openRoom.id });
    await routine("GOALCLOSED", { target: "room-goal", groupId: closedRoom.id });

    const hook = (kind: Kind, extra: Record<string, unknown> = {}) => ok(managerWriter, "POST", "/api/webhooks",
      { name: nameOf(kind), prompt: promptOf(kind), botId, ...extra });
    await hook("HOOK");
    await hook("HOOKCLOSED", { delivery: "post", groupId: closedRoom.id });

    // No app-event service exists here, so the app automation is written where the server keeps it.
    await fixture.stop();
    writeFileSync(join(fixture.dataDir, "app-triggers.json"), JSON.stringify({ version: 1, pollerId: "fixture-poller-0001", cursor: 0, triggers: [{
      id: "app-fixture", name: nameOf("APP"), prompt: promptOf("APP"), botId, runOn: "computer", enabled: true, app: "slack", appName: "Slack",
      event: "SLACK_CHANNEL_MESSAGE_RECEIVED", eventName: "Message", delivery: "poll", accountId: "account", config: {}, remote: { state: "active" },
      createdBy: personKeyOf(managerWriter.person.id), received: 0, filtered: 0, createdAt: Date.now(), updatedAt: Date.now(),
    }] }));
    await fixture.start();
  }, 120_000);

  afterAll(async () => { await fixture?.close(); });

  /** Everything a person's own requests hand them: the lists behind the Automations page and the routine calendar, the
   * app-event list, and the bot's overview. */
  const lists = async (who: FixturePerson) => {
    const routines = await who.api("GET", "/api/routines");
    const webhooks = await who.api("GET", "/api/webhooks");
    const apps = await who.api("GET", "/api/app-triggers");
    const overview = await who.api("GET", `/api/bots/${botId}/overview`);
    expect(routines.body.routines.filter((one: any) => !one.schedule)).toEqual([]);
    const text = (response: { status: number; body: unknown }) => (response.status === 200 ? JSON.stringify(response.body) : "");
    return {
      routines: named(text(routines)), routinePrompts: prompted(text(routines)),
      webhooks: named(text(webhooks)), webhookPrompts: prompted(text(webhooks)),
      apps: named(text(apps)), appPrompts: prompted(text(apps)),
      overview: overview.status === 200 ? named(text(overview)) : overview.status,
    };
  };
  /** Whose instructions come with a list: all of them, unless said. What is listed without them is a summary. */
  const listed = (routines: Kind[], webhooks: Kind[], apps: Kind[], overview: Kind[] | number, content: { routines?: Kind[]; webhooks?: Kind[]; apps?: Kind[] } = {}) =>
    ({ routines, routinePrompts: content.routines ?? routines, webhooks, webhookPrompts: content.webhooks ?? webhooks, apps, appPrompts: content.apps ?? apps, overview });

  const ALL_ROUTINES: Kind[] = ["CHAT", "SCREEN", "SCREENPRIVATE", "ROOMBORN", "GOALOPEN", "GOALCLOSED"];

  it("list and API: the author sees their own, and their rooms' goals and room webhook", async () => {
    // Overview is the bot owner's or bots.manage's, so the author of a routine is refused it.
    expect(await lists(author)).toEqual(listed(ALL_ROUTINES, ["HOOKCLOSED"], [], 403));
  });
  it("list and API: another person who talks to the bot sees only the goal of the room they are in", async () => {
    expect(await lists(other)).toEqual(listed(["GOALOPEN"], [], [], 403));
  });
  // Who only manages bots sees that SCREENPRIVATE, SCREEN, HOOK and APP exist, to pause or take over, and not what they say.
  // ROOMBORN was asked for inside a room this manager does not read: it does not exist for them (Q761). The routine born
  // in a private chat and the closed room's goal and webhook are kept out too.
  const MANAGER_LISTS = listed(["SCREEN", "SCREENPRIVATE"], ["HOOK"], ["APP"], ["SCREEN", "SCREENPRIVATE", "HOOK"], { routines: [], webhooks: [], apps: [] });
  it("list and API: who only manages bots", async () => {
    expect(await lists(manager)).toEqual(MANAGER_LISTS);
  });
  it("list and API: an admin sees exactly what who manages bots sees", async () => {
    expect(await lists(admin)).toEqual(MANAGER_LISTS);
  });
  it("list and API: a person with no access to the bot gets nothing", async () => {
    expect(await lists(outsider)).toEqual(listed([], [], [], 404));
  });
  it("list and API: a manager who also has the bot and is in the closed room", async () => {
    expect(await lists(managerWriter)).toEqual(listed(ALL_ROUTINES.filter((kind) => kind !== "CHAT"), ["HOOK", "HOOKCLOSED"], ["APP"],
      ["SCREEN", "SCREENPRIVATE", "ROOMBORN", "GOALOPEN", "GOALCLOSED", "HOOK", "HOOKCLOSED"], { routines: ["GOALOPEN", "GOALCLOSED"] }));
  });

  /** What the model is handed in this person's own conversation: the active-automations part of its instructions, and
   * what trigger_info answers, list and one by one. */
  const model = async (who: FixturePerson) => {
    chats.set(who, (await ok(who, "POST", `/api/bots/${botId}/tasks`, { title: "Probe" })).task.threadId);
    const list = await botTurn(who, [{ tool: "trigger_info", arguments: { action: "list" } }]);
    const listedText = toolText(list, "trigger_info");
    const ids = [...listedText.matchAll(/"id":\s*"([^"]+)"/g)].map((match) => match[1]!);
    const details = ids.length
      ? toolText(await botTurn(who, ids.map((trigger_id) => ({ tool: "trigger_info", arguments: { action: "list", trigger_id } }))), "trigger_info")
      : "";
    return { active: named(list.system), triggerList: named(listedText), triggerDetailPrompts: prompted(details) };
  };

  const sees = (active: Kind[], triggers: Kind[], content = triggers) => ({ active, triggerList: triggers, triggerDetailPrompts: content });
  // The active-automations part carries only routines born in a conversation the turn may read: screen, webhook and app
  // automations are never in it.
  it("model context: the author's conversation", async () => {
    expect(await model(author)).toEqual(sees(["CHAT"], [...ALL_ROUTINES, "HOOKCLOSED"]));
  }, 60_000);
  // A room's automation is known only to who reads the room (2026-12-24-33).
  it("model context: another person's conversation", async () => {
    expect(await model(other)).toEqual(sees([], ["GOALOPEN"]));
  }, 60_000);
  // Same as the lists: of another person's screen routines the model gets the summary. The rooms' goals are whole, this
  // manager being in the rooms.
  it("model context: the conversation of a manager who has the bot", async () => {
    expect(await model(managerWriter)).toEqual(sees([], ["SCREEN", "SCREENPRIVATE", "ROOMBORN", "GOALOPEN", "GOALCLOSED", "HOOK", "HOOKCLOSED", "APP"],
      ["GOALOPEN", "GOALCLOSED", "HOOK", "HOOKCLOSED", "APP"]));
  }, 60_000);

  // The address is content too: a manager who may take the webhook over is not handed it by the tool either.
  it("model context: no address of a webhook known only in summary", async () => {
    const trigger_id = (await ok(managerWriter, "GET", "/api/webhooks")).webhooks.find((one: any) => one.name === nameOf("HOOK")).id;
    const address = async (who: FixturePerson) => {
      chats.set(who, (await ok(who, "POST", `/api/bots/${botId}/tasks`, { title: "Address" })).task.threadId);
      return toolText(await botTurn(who, [{ tool: "trigger_info", arguments: { action: "list", trigger_id, include_address: true } }]), "trigger_info");
    };
    expect(await address(webhookWriter)).toContain("addressRefused");
    expect(await address(webhookWriter)).not.toContain("/hooks/");
    expect(await address(managerWriter)).toContain("/hooks/");
  }, 90_000);

  it("model context: a turn in another room", async () => {
    const entry = await turn(other, `/api/groups/${openRoom.id}`, openRoom.threadId, [{ tool: "trigger_info", arguments: { action: "list" } }]);
    expect(named(toolText(entry, "trigger_info"))).toEqual(["GOALOPEN"]);
  }, 60_000);

  const idOf = async (kind: Kind) => [...(await ok(author, "GET", "/api/routines")).routines, ...(await ok(managerWriter, "GET", "/api/webhooks")).webhooks]
    .find((one: any) => one.name === nameOf(kind))?.id as string;

  it("a person without the room cannot change or delete its automations", async () => {
    for (const [who, kind] of [[other, "GOALCLOSED"], [webhookWriter, "HOOKCLOSED"]] as const) {
      const trigger_id = await idOf(kind);
      chats.set(who, (await ok(who, "POST", `/api/bots/${botId}/tasks`, { title: "Write" })).task.threadId);
      const entry = await botTurn(who, [
        { tool: "trigger", arguments: { action: "pause", trigger_id }, expectError: true },
        { tool: "delete_trigger", arguments: { trigger_id }, expectError: true },
      ]);
      for (const tool of ["trigger", "delete_trigger"]) {
        expect(toolText(entry, tool)).toContain("No trigger with that id");
        expect(toolText(entry, tool)).not.toContain(promptOf(kind));
      }
    }
    expect((await ok(author, "GET", "/api/routines")).routines.find((one: any) => one.name === nameOf("GOALCLOSED"))).toMatchObject({ enabled: true });
    expect((await ok(managerWriter, "GET", "/api/webhooks")).webhooks.find((one: any) => one.name === nameOf("HOOKCLOSED"))).toMatchObject({ enabled: true });
  }, 60_000);

  it("whoever is in the room still changes its goal from their own conversation", async () => {
    const trigger_id = await idOf("GOALCLOSED");
    chats.set(author, (await ok(author, "POST", `/api/bots/${botId}/tasks`, { title: "Write" })).task.threadId);
    await botTurn(author, [{ tool: "trigger", arguments: { action: "pause", trigger_id } }, { tool: "trigger", arguments: { action: "resume", trigger_id } }]);
    expect((await ok(author, "GET", "/api/routines")).routines.find((one: any) => one.id === trigger_id)).toMatchObject({ enabled: true });
  }, 60_000);

  it("what a run said in its author's private chat stays out of another person's trigger_info", async () => {
    const trigger_id = await idOf("SCREENPRIVATE");
    writeFileSync(fixture.planPath, JSON.stringify({ [botId]: { reply: "OUTPUT-PRIVATE-END" } }));
    const { run } = await ok(author, "POST", `/api/routines/${trigger_id}/run`);
    await until(async () => (await ok(author, "GET", "/api/routines")).runs.find((one: any) => one.id === run.id)?.status === "completed", "the run");
    const read = async (who: FixturePerson) => {
      chats.set(who, (await ok(who, "POST", `/api/bots/${botId}/tasks`, { title: "Read" })).task.threadId);
      return toolText(await botTurn(who, [{ tool: "trigger_info", arguments: { action: "list", trigger_id } }, { tool: "trigger_info", arguments: { action: "list" } }]), "trigger_info");
    };
    expect(await read(author)).toContain("OUTPUT-PRIVATE-END");
    expect(await read(managerWriter)).not.toContain("OUTPUT-PRIVATE-END");
  }, 60_000);

  it("an automation's own run, with nobody typing, knows what its author's conversation knows", async () => {
    const trigger_id = await idOf("SCREEN");
    writeFileSync(fixture.planPath, JSON.stringify({ [botId]: { steps: [{ tool: "trigger_info", arguments: { action: "list" } }], reply: "Done." } }));
    const before = evidence().length;
    const { run } = await ok(author, "POST", `/api/routines/${trigger_id}/run`);
    await until(async () => (await ok(author, "GET", "/api/routines")).runs.find((one: any) => one.id === run.id)?.status === "completed", "the run");
    const entry = evidence().slice(before).find((one) => one.botId === botId)!;
    expect(named(toolText(entry, "trigger_info"))).toEqual([...ALL_ROUTINES, "HOOKCLOSED"]);
  }, 60_000);

  /** The instructions written into the template folder the share tool made. */
  let exported = "";
  const exportedByTool = async (who: FixturePerson) => {
    chats.set(who, (await ok(who, "POST", `/api/bots/${botId}/tasks`, { title: "Export" })).task.threadId);
    const answer = toolText(await botTurn(who, [{ tool: "share", arguments: { action: "export" }, ...(who === other ? { expectError: true } : {}) }]), "share");
    if (!/template folder at (.+?) \(/.test(answer)) return answer;
    // The folder has left the bot's workspace by now; the server keeps it for the card.
    const dir = join(fixture.dataDir, "share");
    exported = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name !== "templates.json")
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8")).join("\n");
    return prompted(exported);
  };
  it("export: the page leaves out what its asker does not see whole, and the share tool needs bots.manage", async () => {
    const page = await manager.api("POST", "/api/share/export", { botId });
    expect(page.body.counts.routines).toBe(0);
    // It says how many stayed out: SCREEN and SCREENPRIVATE, which this manager reads in summary.
    expect(page.body.leftOutRoutines).toBe(2);
    expect((await other.api("POST", "/api/share/export", { botId })).status).toBe(403);
    expect(await exportedByTool(other)).toContain("needs the permission bots.manage");
  }, 60_000);
  it("export: a group's team leaves them out too, and says how many", async () => {
    const unit = (await fixture.api("POST", "/api/org/units", { name: "Ops" })).body.unit.id;
    const me = ((await fixture.api("GET", "/api/identity/me")).body as any).person.id;
    expect((await fixture.api("PUT", `/api/org/units/${unit}/people/${me}`, { role: "responsible" })).status).toBe(200);
    const moved = await fixture.api("PUT", `/api/bots/${botId}/unit`, { unitId: unit });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const page = await manager.api("POST", "/api/share/export", { group: unit });
    expect([page.status, (page.body as any).counts.routines, (page.body as any).leftOutRoutines]).toEqual([201, 0, 2]);
  }, 60_000);

  // 2026-12-24-34. The second manager wrote none of them, and a summary is not exported.
  it("export: the bot's share tool carries what the page would, for whoever asks", async () => {
    expect(await exportedByTool(webhookWriter)).toEqual([]);
    const said = toolText(await botTurn(webhookWriter, [{ tool: "share", arguments: { action: "export" } }]), "share");
    expect(said).toContain("routines of other people stayed out");
  }, 60_000);
  it("export: whoever asks still takes the routine of their own private conversation", async () => {
    await botTurn(managerWriter, [create("NAME-MINE-END", { ...interval, instructions: "PROMPT-MINE-END" })]);
    expect(await exportedByTool(managerWriter)).toEqual([]);
    expect(exported).toContain("PROMPT-MINE-END");
  }, 60_000);

  // 2026-12-24-38. The folder would let a later turn, asked by someone else, read what its exporter saw.
  it("export: no template folder is left in the bot's workspace once it has been delivered", async () => {
    const leftovers = () => {
      const templates = join(fixture.dataDir, "workspaces", botId, "templates");
      return existsSync(templates) ? readdirSync(templates) : [];
    };
    await exportedByTool(webhookWriter);
    expect(leftovers(), "after the share tool's turn").toEqual([]);
    const page = await ok(managerWriter, "POST", "/api/share/export", { botId });
    expect(leftovers(), "after the page's export").toEqual([]);
    expect((await ok(managerWriter, "GET", `/api/share/${page.id}`)).details.routines.length).toBeGreaterThan(0);
    // The kept folder opens to who the card opened to before: whoever may share this bot.
    for (const who of [other, outsider]) {
      expect((await who.api("GET", `/api/share/${page.id}`)).status).toBe(403);
      expect((await who.api("GET", `/api/share/${page.id}/download`)).status).toBe(403);
    }
  }, 90_000);

  // 2026-12-24-39.
  it("export: each person's template stays their own when someone else exports the same bot", async () => {
    const make = async (who: FixturePerson) => (await ok(who, "POST", "/api/share/export", { botId })).id as string;
    const prompts = async (who: FixturePerson, id: string) => JSON.stringify((await ok(who, "GET", `/api/share/${id}`)).details.routines);
    const first = await make(managerWriter);
    expect(await prompts(managerWriter, first)).toContain("PROMPT-MINE-END");
    const second = await make(webhookWriter);
    expect(await prompts(managerWriter, first), "the first person's card").toContain("PROMPT-MINE-END");
    expect(second).not.toBe(first);
    // The person who asks a turn and the person on the page are one owner.
    await exportedByTool(managerWriter);
    const card = (await ok(managerWriter, "GET", `/api/threads/${chats.get(managerWriter)}/messages?limit=50`)).messages.findLast((line: any) => line.template);
    expect(card.template.id).toBe(first);
  }, 90_000);

  it("model context: who has no access to the bot, or only manages it, cannot open a turn at all", async () => {
    for (const who of [manager, admin, outsider]) {
      const sent = await who.api("POST", `/api/bots/${botId}/tasks`, { title: "Probe" });
      expect(sent.status).toBe(404);
    }
  });

  // ADR 0027, F3: what the bot's tools answer about another person's automation, and the receipts they leave.
  it("model context: a manager out of a room is not told of what was born in it, and reads a summary of the rest", async () => {
    chats.set(webhookWriter, (await ok(webhookWriter, "POST", `/api/bots/${botId}/tasks`, { title: "Summary" })).task.threadId);
    const list = toolText(await botTurn(webhookWriter, [{ tool: "trigger_info", arguments: { action: "list" } }]), "trigger_info");
    expect(named(list)).not.toContain("ROOMBORN");
    expect(named(list)).toContain("SCREEN");
    const trigger_id = await idOf("SCREEN");
    const one = toolText(await botTurn(webhookWriter, [{ tool: "trigger_info", arguments: { action: "list", trigger_id } }]), "trigger_info");
    expect(one).toContain('"contentHidden": true');
    expect(one).toContain("The instructions are ana's");
    for (const invented of ["continuity", "sameConversation", "overlap", "runOnStartup", "instructionsTruncated"]) expect(one).not.toContain(invented);
  }, 90_000);

  it("receipts: who does not see one whole pauses, resumes and deletes it without being handed its content", async () => {
    const targets = [await idOf("SCREEN"), (await ok(managerWriter, "GET", "/api/webhooks")).webhooks.find((one: any) => one.name === nameOf("HOOK")).id, "app-fixture"];
    chats.set(webhookWriter, (await ok(webhookWriter, "POST", `/api/bots/${botId}/tasks`, { title: "Receipts" })).task.threadId);
    const thread = chats.get(webhookWriter)!;
    const cards = async () => (await ok(webhookWriter, "GET", `/api/threads/${thread}/messages?limit=100`)).messages.filter((line: any) => line.card);
    const entry = await botTurn(webhookWriter, [...targets.flatMap((trigger_id) => [
      { tool: "trigger", arguments: { action: "pause", trigger_id } }, { tool: "trigger", arguments: { action: "resume", trigger_id } },
    ]), { tool: "delete_trigger", arguments: { trigger_id: targets[0] } }]);
    expect(prompted(toolText(entry, "trigger"))).toEqual([]);
    expect(prompted(toolText(entry, "delete_trigger"))).toEqual([]);
    const made = await cards();
    expect(made).toHaveLength(7);
    expect(JSON.stringify(made)).not.toContain("PROMPT-");
    const deleted = made.find((line: any) => line.card.routineRequest?.operation.action === "delete").card;
    expect(deleted.routineRequest.undo).toMatchObject({ kept: true });
    expect(deleted.routineRequest.undo.before).toBeUndefined();
    // Pausing and resuming undo without the content.
    const paused = made.find((line: any) => line.card.webhookRequest?.operation.action === "resume").card;
    expect((await webhookWriter.api("POST", `/api/threads/${thread}/undo`, { requestId: paused.requestId })).status).toBe(200);
    expect((await webhookWriter.api("POST", `/api/threads/${thread}/undo`, { requestId: deleted.requestId })).status).toBe(200);
  }, 120_000);

  it("receipts: Undo gives the automation back to its author, content and all, without the receipt carrying it", async () => {
    await ok(author, "POST", "/api/routines", { name: "NAME-BACK-END", prompt: "PROMPT-BACK-END", botId, runOn: "computer", schedule: { type: "once", at: Date.now() + 86_400_000 } });
    const read = async (who: FixturePerson) => (await ok(who, "GET", "/api/routines")).routines.find((one: any) => one.name === "NAME-BACK-END");
    const trigger_id = (await read(author)).id;
    chats.set(managerWriter, (await ok(managerWriter, "POST", `/api/bots/${botId}/tasks`, { title: "Back" })).task.threadId);
    const thread = chats.get(managerWriter)!;
    const card = async () => (await ok(managerWriter, "GET", `/api/threads/${thread}/messages?limit=100`)).messages.findLast((line: any) => line.card?.routineRequest).card;
    const undo = async (made: any) => expect((await managerWriter.api("POST", `/api/threads/${thread}/undo`, { requestId: made.requestId })).status).toBe(200);

    await botTurn(managerWriter, [{ tool: "trigger", arguments: { action: "update", trigger_id, instructions: "Something of mine." } }]);
    expect((await read(managerWriter)).createdBy).toBe(personKeyOf(managerWriter.person.id));
    const edited = await card();
    expect(edited.routineRequest.undo).toMatchObject({ kept: true });
    expect(JSON.stringify(edited)).not.toContain("PROMPT-");
    await fixture.stop();
    await fixture.start();
    await undo(edited);
    expect(await read(author)).toMatchObject({ createdBy: personKeyOf(author.person.id), prompt: "PROMPT-BACK-END" });
    expect(JSON.stringify(await ok(author, "GET", "/api/inbox"))).toMatch(/NAME-BACK-END.*yours again/);
    expect((await read(managerWriter)).prompt).toBeUndefined();

    await botTurn(managerWriter, [{ tool: "delete_trigger", arguments: { trigger_id } }]);
    const removed = await card();
    expect(JSON.stringify(removed)).not.toContain("PROMPT-");
    await undo(removed);
    expect(await read(author)).toMatchObject({ createdBy: personKeyOf(author.person.id), prompt: "PROMPT-BACK-END" });
  }, 180_000);

  it("receipts: the author keeps the instructions and the Undo of their own", async () => {
    await ok(author, "POST", "/api/routines", { name: "NAME-OWNDEL-END", prompt: "PROMPT-OWNDEL-END", botId, runOn: "computer", schedule: { type: "once", at: Date.now() + 86_400_000 } });
    const trigger_id = (await ok(author, "GET", "/api/routines")).routines.find((one: any) => one.name === "NAME-OWNDEL-END").id;
    chats.set(author, (await ok(author, "POST", `/api/bots/${botId}/tasks`, { title: "Own receipts" })).task.threadId);
    const thread = chats.get(author)!;
    await botTurn(author, [{ tool: "delete_trigger", arguments: { trigger_id } }]);
    const card = (await ok(author, "GET", `/api/threads/${thread}/messages?limit=50`)).messages.findLast((line: any) => line.card?.routineRequest).card;
    expect(card.subtitle).toContain("PROMPT-OWNDEL-END");
    expect((await author.api("POST", `/api/threads/${thread}/undo`, { requestId: card.requestId })).status).toBe(200);
  }, 90_000);

  it("take over by talking: a card first, answered only by who asked, and never from a room", async () => {
    await ok(author, "POST", "/api/routines", { name: "NAME-TAKEN-END", prompt: "PROMPT-TAKEN-END", botId, runOn: "computer", schedule: { type: "once", at: Date.now() + 86_400_000 } });
    const read = async () => (await ok(managerWriter, "GET", "/api/routines")).routines.find((one: any) => one.name === "NAME-TAKEN-END");
    const id = (await read()).id;
    const take = [{ tool: "trigger", arguments: { action: "take", trigger_id: id } }];
    const inRoom = await turn(managerWriter, `/api/groups/${openRoom.id}`, openRoom.threadId, take);
    expect(toolText(inRoom, "trigger")).toContain("did not apply");
    chats.set(managerWriter, (await ok(managerWriter, "POST", `/api/bots/${botId}/tasks`, { title: "Take" })).task.threadId);
    const thread = chats.get(managerWriter)!;
    const asked = await botTurn(managerWriter, take);
    expect(toolText(asked, "trigger")).toContain("card");
    const card = (await ok(managerWriter, "GET", `/api/threads/${thread}/messages?limit=50`)).messages.findLast((line: any) => line.card?.takeRequest).card;
    expect(card).toMatchObject({ takeRequest: { automation: id }, options: ["Confirm", "Cancel"] });
    expect(JSON.stringify(card)).not.toContain("PROMPT-TAKEN-END");
    expect((await read()).createdBy).toBe(personKeyOf(author.person.id));
    const answer = (who: FixturePerson) => who.api("POST", `/api/bots/${botId}/respond`, { requestId: card.requestId, behavior: "allow", threadId: thread });
    expect((await answer(author)).status).toBeGreaterThanOrEqual(400);
    expect((await read()).createdBy).toBe(personKeyOf(author.person.id));
    expect((await answer(managerWriter)).status).toBe(200);
    expect(await read()).toMatchObject({ createdBy: personKeyOf(managerWriter.person.id), prompt: "PROMPT-TAKEN-END" });
  }, 120_000);
});

// 2026-12-13-10, F0: what who only manages bots is handed of each automation's content, what stays out already, and what
// happens to one made by who manages a bot without reading it (Q758).
describe.skipIf(process.platform === "win32")("the content of another person's automation, as who manages bots gets it", () => {
  let fixture: RestartableServer;
  let botId = "";
  let ownBotId = "";
  let author: FixturePerson;
  let manager: FixturePerson;
  /** Manages bots and may make automations, and is not given this bot's conversations. */
  let blind: FixturePerson;
  /** Has no access to the bot at all. */
  let outsider: FixturePerson;

  const later = () => ({ type: "once", at: Date.now() + 30 * 86_400_000 });
  const get = async (who: FixturePerson, path: string) => (await who.api("GET", path)).body as any;
  const made = async (who: FixturePerson, path: string, body: unknown) => {
    const response = await who.api("POST", path, body);
    expect(response.status, `${path} ${JSON.stringify(response.body)}`).toBe(201);
    return response.body as any;
  };

  beforeAll(async () => {
    fixture = await launchRestartableServer({ scripted: true });
    const person = (name: string, permissions: Parameters<typeof seedFixturePerson>[2]["permissions"]) =>
      seedFixturePerson(fixture.dataDir, fixture.url, { email: `${name}@acme.test`, name, permissions });
    author = person("ana", ["routines.create", "bots.manage", "webhooks.create", "bots.create", "bots.trust"]);
    manager = person("marta", ["bots.manage"]);
    blind = person("bia", ["bots.manage", "routines.create", "webhooks.create"]);
    outsider = person("caio", ["routines.create"]);
    botId = ((await fixture.api("POST", "/api/bots", withOnly({ name: "Helper", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } }, "automations", "pages"))).body as any).bot.id;
    expect((await fixture.api("PUT", `/api/bots/${botId}/access`, { everyone: "none", people: { [personKeyOf(author.person.id)]: "edit" } })).status).toBe(200);
    ownBotId = (await get(author, "/api/bots?messages=0")).bots.find((bot: any) => bot.defaultBot).id;

    for (const [mark, bot] of [["SHARED", botId], ["OWN", ownBotId]] as const) {
      await made(author, "/api/routines", { name: `NAME-${mark}`, prompt: `PROMPT-${mark}-ROUTINE`, botId: bot, runOn: "computer", schedule: later(), script: { code: `console.log("SCRIPT-${mark}")` } });
      await made(author, "/api/webhooks", { name: `NAME-${mark}`, prompt: `PROMPT-${mark}-HOOK`, botId: bot });
    }
    await fixture.stop();
    const app = (mark: string, bot: string) => ({
      id: `app-${mark.toLowerCase()}`, name: `NAME-${mark}`, prompt: `PROMPT-${mark}-APP`, botId: bot, runOn: "computer", enabled: true, app: "slack", appName: "Slack",
      event: "SLACK_CHANNEL_MESSAGE_RECEIVED", eventName: "Message", delivery: "poll", accountId: `ACCOUNT-${mark}`, config: { channel: `CONFIG-${mark}` },
      verificationSample: `SAMPLE-${mark}`, remote: { state: "active" }, createdBy: personKeyOf(author.person.id), received: 0, filtered: 0, createdAt: Date.now(), updatedAt: Date.now(),
    });
    writeFileSync(join(fixture.dataDir, "app-triggers.json"), JSON.stringify({ version: 1, pollerId: "fixture-poller-0001", cursor: 0, triggers: [app("SHARED", botId), app("OWN", ownBotId)] }));
    // Unattended work of that app event: one action waits for its author, and one was refused.
    const subject = { kind: "app", id: "app-shared" }, responsible = personKeyOf(author.person.id);
    writeFileSync(join(fixture.dataDir, "mandate-pending.json"), JSON.stringify({ v: 1, pending: [{ id: "pend-1", botId, threadId: "t-hidden", generation: "g", cls: "send-pay", tool: "TOOL-HIDDEN", target: "TARGET-HIDDEN", subject, responsible, reason: "outside-mandate", state: "waiting", at: Date.now(), expiresAt: Date.now() + 3_600_000 }] }));
    writeFileSync(join(fixture.dataDir, "automation-log.json"), JSON.stringify({ v: 1, told: [], events: [{ at: Date.now(), type: "mandate-refused", subject, responsible, cls: "delete", tool: "TOOL-HIDDEN", source: "mcp:SOURCE-HIDDEN", reason: "outside-mandate", needsAttention: false, count: 2 }] }));
    await fixture.start();
  }, 120_000);

  afterAll(async () => { await fixture?.close(); });

  const handed = async (who: FixturePerson) => ({
    routines: (await get(who, "/api/routines")).routines, webhooks: (await get(who, "/api/webhooks")).webhooks, apps: (await get(who, "/api/app-triggers")).triggers,
  });

  it("a routine, webhook and app event of another person arrive as a summary", async () => {
    const { routines, webhooks, apps } = await handed(manager);
    for (const one of [routines[0], webhooks[0], apps[0]]) expect(one).toMatchObject({ name: "NAME-SHARED", createdBy: personKeyOf(author.person.id), contentHidden: true });
    expect(routines[0].schedule).toMatchObject({ type: "once" });
    expect(apps[0]).toMatchObject({ app: "slack", eventName: "Message", remote: { state: "active" } });
    const all = JSON.stringify([routines, webhooks, apps]);
    for (const content of ["PROMPT-", "SCRIPT-", "CONFIG-", "ACCOUNT-", "SAMPLE-", "endpointId", "attachments"]) expect(all).not.toContain(content);
    expect((await handed(author)).webhooks.find((one: any) => one.botId === botId)).toMatchObject({ prompt: "PROMPT-SHARED-HOOK", endpointId: expect.any(String) });
  });

  it("a summary names its author and keeps content, conversation and address out, on the list and in what a change answers", async () => {
    const { routines, webhooks, apps } = await handed(manager);
    const items = [["routines", routines[0].id, "routine"], ["webhooks", webhooks[0].id, "webhook"], ["app-triggers", apps[0].id, "trigger"]] as const;
    const answered: any[] = [];
    for (const [path, id, key] of items) {
      // Pausing is open to who manages the bot, and answers with the item as they see it; its author turns it on again.
      const paused = await blind.api("PATCH", `/api/${path}/${id}`, { enabled: false });
      expect(paused.status, JSON.stringify(paused.body)).toBe(200);
      answered.push((paused.body as any)[key]);
      expect((await author.api("PATCH", `/api/${path}/${id}`, { enabled: true })).status).toBe(200);
    }
    for (const summary of [routines[0], webhooks[0], apps[0], ...answered]) {
      expect(summary).toMatchObject({ contentHidden: true, authorName: "ana" });
      expect(Object.keys(summary).filter((key) => /prompt|thread|script|config|account|sample|endpoint/i.test(key))).toEqual([]);
      expect(JSON.stringify(summary)).not.toContain("acme.test");
    }
    expect((await get(author, "/api/routines")).routines.find((mine: any) => mine.botId === botId).authorName).toBeUndefined();
    expect(JSON.stringify(await handed(outsider))).not.toContain('"ana"');
  });

  it("who only sees one in summary gets how many wait and were refused, and not what", async () => {
    const activity = await get(manager, "/api/automations/app-shared/activity");
    expect(activity).toEqual({ summary: true, waiting: 1, refused: 2, events: [], pendings: [] });
    const mandate = await get(manager, "/api/automations/app-shared/mandate");
    expect(Object.keys(mandate)).toEqual(["responsible"]);
    const counts = await get(manager, "/api/automations/activity");
    expect(counts.automations["app-shared"]).toEqual({ waiting: 1, mine: 0 });
    expect(JSON.stringify([activity, mandate, counts])).not.toContain("HIDDEN");
    expect((await manager.api("POST", "/api/automations/app-shared/pendings/pend-1", { allow: true })).status).toBe(403);
    expect(JSON.stringify(await get(author, "/api/automations/app-shared/activity"))).toContain("TOOL-HIDDEN");
    expect((await outsider.api("GET", "/api/automations/app-shared/activity")).status).toBe(404);
  });

  it("nothing of an automation on another person's own DmzBot arrives", async () => {
    const all = JSON.stringify(await handed(manager));
    expect(all).not.toContain("NAME-OWN");
    expect(all).not.toContain("-OWN");
  });

  it("live events carry the summary to who manages bots, and everything to the author", async () => {
    const as = (who: FixturePerson) => ({ as: { cookie: who.cookie, token: who.token, env: {} } as never });
    const events = await openSse(`${fixture.url}/api/events`, {}, as(manager));
    const own = await openSse(`${fixture.url}/api/events`, {}, as(author));
    try {
      const routineId = (await get(author, "/api/routines")).routines.find((one: any) => one.botId === botId).id;
      const hookId = (await get(author, "/api/webhooks")).webhooks.find((one: any) => one.botId === botId).id;
      expect((await author.api("PATCH", `/api/routines/${routineId}`, { prompt: "PROMPT-SHARED-EDITED" })).status).toBe(200);
      expect((await author.api("PATCH", `/api/webhooks/${hookId}`, { prompt: "PROMPT-SHARED-HOOK-EDITED" })).status).toBe(200);
      expect((await author.api("PATCH", "/api/app-triggers/app-shared", { prompt: "PROMPT-SHARED-APP-EDITED" })).status).toBe(200);
      for (const [kind, key, id, edited] of [["routine", "routine", routineId, "PROMPT-SHARED-EDITED"], ["webhook", "webhook", hookId, "PROMPT-SHARED-HOOK-EDITED"], ["app-trigger", "trigger", "app-shared", "PROMPT-SHARED-APP-EDITED"]] as const) {
        const about = (frame: any) => frame.kind === kind && frame[key]?.id === id;
        expect(JSON.stringify(await own.until(about))).toContain(edited);
        const sent = JSON.stringify(await events.until(about));
        expect(sent).toContain('"contentHidden":true');
        expect(sent).toContain('"authorName":"ana"');
        for (const hidden of ["PROMPT-", "acme.test", "ThreadId", "endpointId"]) expect(sent).not.toContain(hidden);
      }
    } finally {
      events.close();
      own.close();
    }
  }, 60_000);

  it("who may take another's automation over gets neither its address nor what its run says without doing so", async () => {
    const hookId = (await get(author, "/api/webhooks")).webhooks.find((one: any) => one.botId === botId).id;
    const routineId = (await get(author, "/api/routines")).routines.find((one: any) => one.botId === botId).id;
    const address = await blind.api("GET", `/api/webhooks/${hookId}/address`);
    const rotated = await blind.api("POST", `/api/webhooks/${hookId}/rotate`);
    expect([address.status, rotated.status]).toEqual([403, 403]);
    expect(JSON.stringify([address.body, rotated.body])).not.toContain("credential");
    // Its history says why each tick ended as it did.
    expect((await get(blind, `/api/routines?history=${routineId}`)).occurrences).toBeUndefined();
    expect((await get(author, `/api/routines?history=${routineId}`)).occurrences).toEqual(expect.any(Array));
    // Q897: nor may they run it, which would spend the author's authority; taking it over comes first.
    expect((await blind.api("POST", `/api/routines/${routineId}/run`)).status).toBe(403);
    expect((await blind.api("POST", `/api/webhooks/${hookId}/test`, {})).status).toBe(403);
    expect((await blind.api("POST", "/api/app-triggers/app-shared/test", {})).status).toBe(403);
  }, 60_000);

  // Q758: it is made, runs and does not pause; the answer already reaches its author's inbox, not their run list.
  it("who manages a bot without reading it makes a routine that runs, and hears its answer only in the inbox", async () => {
    expect((await blind.api("POST", `/api/bots/${botId}/tasks`, { title: "Probe" })).status).toBe(404);
    await made(blind, "/api/webhooks", { name: "NAME-BLIND-HOOK", prompt: "PROMPT-BLIND-HOOK", botId });
    const { routine } = await made(blind, "/api/routines", { name: "NAME-BLIND", prompt: "PROMPT-BLIND", botId, runOn: "computer", schedule: later() });
    writeFileSync(fixture.planPath, JSON.stringify({ [botId]: { reply: "OUTPUT-BLIND" } }));
    await made(blind, `/api/routines/${routine.id}/run`, {});
    const deadline = Date.now() + 30_000;
    while (!JSON.stringify(await get(blind, "/api/inbox")).includes("OUTPUT-BLIND")) {
      expect(Date.now(), "the answer in the inbox").toBeLessThan(deadline);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const after = await get(blind, "/api/routines");
    const mine = after.routines.find((one: any) => one.id === routine.id);
    expect(mine).toMatchObject({ enabled: true, weekRuns: { ok: 1, total: 1 } });
    expect(after.runs.filter((run: any) => run.routineId === routine.id)).toEqual([]);
    expect((await blind.api("GET", `/api/threads/${mine.lastReportedThreadId}/messages`)).status).toBe(404);
    expect(JSON.stringify(await get(manager, "/api/inbox"))).not.toContain("OUTPUT-BLIND");
    // The follow-up carries the run's state and answer to who made it, and to no one else.
    const followUp = await get(blind, `/api/automations/${routine.id}/activity`);
    expect(followUp.runs).toEqual([{ id: expect.any(String), at: expect.any(Number), status: "completed", answer: "OUTPUT-BLIND" }]);
    for (const other of [manager, author]) expect(JSON.stringify(await get(other, `/api/automations/${routine.id}/activity`))).not.toContain("OUTPUT-BLIND");
    expect((await blind.api("POST", `/api/routines/${routine.id}/take`)).status).toBe(200);
    expect((await author.api("POST", `/api/routines/${routine.id}/take`)).status).toBe(200);
    expect((await get(author, `/api/automations/${routine.id}/activity`)).runs ?? []).toEqual([]);
  }, 90_000);

  it("take over: only with the permission and the bot, the author hears it once, and their mandate does not come along", async () => {
    const found = async (who: FixturePerson, path: string, list: string) => (await get(who, path))[list].find((one: any) => one.botId === botId && one.name === "NAME-SHARED");
    const items = [["routines", "/api/routines", "routines"], ["webhooks", "/api/webhooks", "webhooks"], ["app-triggers", "/api/app-triggers", "triggers"]] as const;
    const notices = async () => ((JSON.stringify(await get(author, "/api/inbox")).match(/took over your automation/g)) ?? []).length;
    const routineId = (await found(author, "/api/routines", "routines")).id;
    const given = await author.api("PUT", `/api/automations/${routineId}/mandate`, { classes: ["write"], native: "refused", outside: "refuse" });
    expect(given.status, JSON.stringify(given.body)).toBe(200);
    expect((await manager.api("POST", `/api/routines/${routineId}/take`)).status, "without the permission to make one").toBe(403);
    expect((await found(author, "/api/routines", "routines")).createdBy).toBe(personKeyOf(author.person.id));
    const ownRoutine = (await get(author, "/api/routines")).routines.find((one: any) => one.botId === ownBotId).id;
    expect((await blind.api("POST", `/api/routines/${ownRoutine}/take`)).status, "not seen").toBe(404);
    expect(await notices()).toBe(0);
    for (const [kind, path, list] of items) {
      const before = await notices(), id = (await found(author, path, list)).id;
      expect((await blind.api("POST", `/api/${kind}/${id}/take`)).status, kind).toBe(200);
      expect((await blind.api("POST", `/api/${kind}/${id}/take`)).status, `${kind} again`).toBe(200);
      const now = await found(blind, path, list);
      expect(now, kind).toMatchObject({ createdBy: personKeyOf(blind.person.id), enabled: true });
      expect(now.contentHidden, kind).toBeUndefined();
      expect(await notices(), `${kind}: told once`).toBe(before + 1);
    }
    expect((await get(blind, `/api/automations/${routineId}/mandate`)).mandate).toBeNull();
  }, 90_000);

  // 13-10: run now is the author's authority, so who does not hold the area is refused, and nobody runs what has none.
  it("run now: refused to who could not take it over, and to everyone once its author is gone", async () => {
    const { routine } = await made(author, "/api/routines", { name: "NAME-RUN", prompt: "PROMPT-RUN", botId, runOn: "computer", schedule: later() });
    const { webhook } = await made(author, "/api/webhooks", { name: "NAME-RUN", prompt: "PROMPT-RUN", botId });
    expect((await author.api("POST", "/api/app-triggers/app-shared/take")).status).toBe(200);
    const runs = [["routine", `/api/routines/${routine.id}/run`], ["webhook", `/api/webhooks/${webhook.id}/test`], ["app event", "/api/app-triggers/app-shared/test"]] as const;
    for (const [kind, path] of runs) expect((await manager.api("POST", path, {})).status, `${kind} by who only manages bots`).toBe(403);
    // The author leaves: what they made is nobody's to run until someone takes it over.
    await fixture.stop();
    for (const [file, list, ids] of [["routines.json", "routines", [routine.id]], ["webhooks.json", "webhooks", [webhook.id]], ["app-triggers.json", "triggers", ["app-shared"]]] as const) {
      const saved = JSON.parse(readFileSync(join(fixture.dataDir, file), "utf8"));
      for (const one of saved[list]) if ((ids as readonly string[]).includes(one.id)) one.createdBy = "p_removedperson000000000";
      writeFileSync(join(fixture.dataDir, file), JSON.stringify(saved));
    }
    await fixture.start();
    const refused: Record<string, number> = {};
    for (const [kind, path] of runs) refused[kind] = (await blind.api("POST", path, {})).status;
    expect(refused).toEqual({ routine: 403, webhook: 403, "app event": 403 });
    expect((await get(blind, "/api/routines")).routines.find((one: any) => one.id === routine.id)).toMatchObject({ enabled: false, pausedReason: "author-inactive" });
  }, 90_000);

  it("changing what another person's routine does asks for the take over first, and then goes through", async () => {
    await made(author, "/api/routines", { name: "NAME-ASK", prompt: "PROMPT-ASK", botId, runOn: "computer", schedule: later() });
    const theirs = async () => (await get(blind, "/api/routines")).routines.find((one: any) => one.name === "NAME-ASK");
    const before = await theirs();
    expect(before).toMatchObject({ createdBy: personKeyOf(author.person.id), contentHidden: true });
    const { id } = before;
    for (const patch of [{ prompt: "Do something else" }, { schedule: later() }, { enabled: false, prompt: "Do something else" }]) {
      const refused = await blind.api("PATCH", `/api/routines/${id}`, patch);
      expect(refused.status, JSON.stringify(patch)).toBe(409);
      expect((refused.body as any).error).toContain(`/api/routines/${id}/take`);
    }
    expect(await theirs()).toMatchObject({ createdBy: personKeyOf(author.person.id), contentHidden: true, enabled: true });
    expect((await blind.api("POST", `/api/routines/${id}/take`)).status).toBe(200);
    expect((await blind.api("PATCH", `/api/routines/${id}`, { prompt: "Do something else" })).status).toBe(200);
    expect(await theirs()).toMatchObject({ createdBy: personKeyOf(blind.person.id), prompt: "Do something else" });
  });

  // Q919: a webhook and an app event follow the routine's rule.
  it("changing what another person's webhook or app event does asks for the take over first too", async () => {
    await made(author, "/api/webhooks", { name: "NAME-ASK", prompt: "PROMPT-ASK", botId });
    await fixture.stop();
    const file = join(fixture.dataDir, "app-triggers.json"), saved = JSON.parse(readFileSync(file, "utf8"));
    const shared = saved.triggers.find((one: any) => one.id === "app-shared");
    saved.triggers.push({ ...shared, id: "app-ask", name: "NAME-ASK", prompt: "PROMPT-ASK", createdBy: personKeyOf(author.person.id), enabled: true, pausedReason: undefined });
    writeFileSync(file, JSON.stringify(saved));
    await fixture.start();
    for (const [path, list] of [["webhooks", "webhooks"], ["app-triggers", "triggers"]] as const) {
      const theirs = async () => (await get(blind, `/api/${path}`))[list].find((one: any) => one.name === "NAME-ASK");
      const before = await theirs();
      expect(before, path).toMatchObject({ createdBy: personKeyOf(author.person.id), contentHidden: true });
      const { id } = before;
      for (const patch of [{ prompt: "Do something else" }, { enabled: false, prompt: "Do something else" }]) {
        const refused = await blind.api("PATCH", `/api/${path}/${id}`, patch);
        expect(refused.status, `${path} ${JSON.stringify(patch)}`).toBe(409);
        expect((refused.body as any).error).toContain(`/api/${path}/${id}/take`);
      }
      expect(await theirs(), path).toMatchObject({ createdBy: personKeyOf(author.person.id), contentHidden: true, enabled: true });
      expect((await blind.api("POST", `/api/${path}/${id}/take`)).status, path).toBe(200);
      expect((await blind.api("PATCH", `/api/${path}/${id}`, { prompt: "Do something else" })).status, path).toBe(200);
      expect(await theirs(), path).toMatchObject({ createdBy: personKeyOf(blind.person.id), prompt: "Do something else" });
    }
  }, 90_000);
});
