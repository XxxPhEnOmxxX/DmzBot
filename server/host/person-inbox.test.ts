import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { Notification } from "../../shared/notification.ts";
import { key, BEN, CLEO, teamInbox } from "../testing/team-inbox-fixture.ts";
import { PERSON_INBOX_FILE } from "./person-inbox.ts";

const fixtures: Array<ReturnType<typeof teamInbox>> = [];
const fixture = (options: Parameters<typeof teamInbox>[0] = {}) => { const made = teamInbox(options); fixtures.push(made); return made; };
afterEach(() => { for (const made of fixtures.splice(0)) made.close(); });

const ask = (botId: string, botName: string, threadId: string, kind: Notification["kind"] = "approval"): Notification =>
  ({ kind, botId, botName, threadId, title: `${botName} needs approval`, body: "Run: rm -rf ./build" });
const card = (requestId: string) => ({ title: "Run a command?", subtitle: "rm -rf ./build", options: ["Allow", "Deny"], requestId, tool: "Bash", requestType: "permission" as const });


describe("asks routed to a person", () => {
  it("copies an approval Ben owns into his inbox, tells him once, in the conversation he reads, and answers the copy where it was asked", () => {
    const f = fixture();
    f.bots.find((bot) => bot.id === "reporter")!.tasks.push({ threadId: "rep-shared", title: "Weekly numbers" });
    const asked = f.store.appendMessage("rep-shared", { role: "bot", kind: "options", text: "Run a command?", card: card("req-1") });
    const sent = f.team.route(ask("reporter", "Reporter", "rep-shared"));
    const inbox = f.inboxOf(BEN);
    expect(sent).toEqual({ ...ask("reporter", "Reporter", "rep-shared"), forPerson: key(BEN.email) });
    const copy = f.lines(inbox.threadId)[0]!;
    expect(copy).toMatchObject({ kind: "options", card: card("req-1"), inbox: { kind: "ask", from: { name: "Reporter", botId: "reporter" }, origin: { threadId: "rep-shared", title: "Weekly numbers" } } });
    expect(f.team.inbox.answeredIn(inbox.threadId, "req-1")).toBe("rep-shared");
    expect(f.team.inbox.answeredIn(inbox.threadId, "req-other")).toBe(inbox.threadId);
    expect(f.team.route(ask("reporter", "Reporter", "rep-shared")), "the same card again is the same line").toMatchObject({ threadId: "rep-shared" });
    expect(f.lines(inbox.threadId)).toHaveLength(1);
    f.store.patchMessage("rep-shared", asked.id, { card: { ...card("req-1"), answered: "allow" } });
    expect(f.lines(inbox.threadId)[0]!.card).toMatchObject({ answered: "allow" });
    expect(f.notified).toEqual([]);
  });

  it("leaves an ask in the person's own chat where they are, an Admins' ask and anything not an ask as they are", () => {
    const f = fixture();
    const own = ask("scout", "Scout", "ben-private");
    expect(f.team.route(own), "as it is, naming whose chat it is").toEqual({ ...own, forPerson: key(BEN.email) });
    const mainChief = { id: "nobodys", name: "Nobody's", color: "silver" as const, threadId: "n-main", tasks: [{ threadId: "n-main", title: "Nobody's" }] };
    f.bots.push(mainChief);
    const admins = ask("nobodys", "Nobody's", "n-main");
    expect(f.team.route(admins)).toBe(admins);
    const done: Notification = { kind: "done", botId: "scout", botName: "Scout", threadId: "scout-main", title: "Scout finished", body: "Done." };
    expect(f.team.route(done)).toBe(done);
    expect(f.team.inbox.home(key(BEN.email))).not.toBeNull();
    expect(f.lines(f.inboxOf(BEN).threadId)).toEqual([]);
  });

  it("brings a routine's report and its failures, even from the person's own chat, and labels where they came from", () => {
    const f = fixture();
    const report: Notification = { kind: "done", botId: "scout", botName: "Scout", threadId: "ben-private", title: "Scout finished", body: "Daily digest: 3 new leads." };
    const sent = f.team.route(report, { routine: true });
    const inbox = f.inboxOf(BEN);
    expect(sent).toMatchObject({ kind: "done", threadId: inbox.threadId, forPerson: key(BEN.email), title: "Scout finished" });
    expect(f.lines(inbox.threadId)[0]).toMatchObject({ text: "Daily digest: 3 new leads.", inbox: { kind: "result", origin: { threadId: "ben-private", title: "Ben and Scout" } } });
    f.team.route({ kind: "routine-failed", botId: "reporter", botName: "Reporter", threadId: "rep-main", title: "Reporter's routine failed", body: "Timed out" });
    expect(f.lines(inbox.threadId)[1]).toMatchObject({ inbox: { kind: "notice", from: { name: "Reporter" } } });
  });

  it("brings work handed on from Ben's chat that waits on him, though it runs in a chat of his own", () => {
    const f = fixture({ handed: { "ben-private": "mc-main" } });
    const sent = f.team.route(ask("scout", "Scout", "ben-private", "question"));
    const inbox = f.inboxOf(BEN);
    expect(sent).toMatchObject({ kind: "question", threadId: "ben-private", forPerson: key(BEN.email) });
    expect(f.lines(inbox.threadId)[0]).toMatchObject({ inbox: { kind: "ask", from: { name: "Scout" }, origin: { threadId: "ben-private" } } });
  });

  it("does nothing off a team", () => {
    const f = fixture({ team: false });
    const one = ask("reporter", "Reporter", "rep-main");
    expect(f.team.route(one)).toBe(one);
  });
});

describe("finished work in a person's inbox", () => {
  const report = (): Notification => ({ kind: "done", botId: "scout", botName: "Scout", threadId: "ben-private", title: "Scout finished", body: "Daily digest: 3 new leads." });

  it("takes a routine's report out of the inbox once the person has read it", () => {
    const f = fixture();
    f.team.route(report(), { routine: true });
    const person = key(BEN.email);
    const row = f.team.inbox.view(person)!.rows[0]!;
    expect(row).toMatchObject({ kind: "result", tab: "info" });
    f.team.inbox.markRead(person, row.id);
    expect(f.team.inbox.view(person)!.rows[0]!.tab).toBe("done");
    expect(f.team.inbox.view(person)!.rows.filter((one) => one.tab === "info"), "the inbox holds only what needs them").toEqual([]);
    expect(f.team.inbox.markRead(person, row.id, false), "made new again").toBe(true);
    expect(f.team.inbox.view(person)!.rows[0]).toMatchObject({ tab: "info", unread: true });
  });

  it("points the line at the message it came from, so a client can open the conversation there", () => {
    const f = fixture();
    const said = f.said("ben-private", "Can you look at the deck?", BEN);
    f.team.route(report(), { routine: true });
    expect(f.team.inbox.view(key(BEN.email))!.rows[0]!.origin?.messageId).toBe(said.id);
  });
});

describe("what still waits on the person", () => {
  const question = (requestId: string) => ({ title: "Your bot has a question", subtitle: "Which landing page?", options: ["Home", "Pricing"], requestId, requestType: "question" as const });
  const asked = (f: ReturnType<typeof fixture>, threadId: string, requestId: string, made: ReturnType<typeof card | typeof question> = card(requestId)) => {
    if (!f.bots.find((bot) => bot.id === "reporter")!.tasks.some((task) => task.threadId === threadId)) f.bots.find((bot) => bot.id === "reporter")!.tasks.push({ threadId, title: threadId });
    const line = f.store.appendMessage(threadId, { role: "bot", kind: "options", text: made.title, card: made });
    f.team.route(ask("reporter", "Reporter", threadId, made.requestType === "question" ? "question" : "approval"));
    return line;
  };

  it("counts an ask only while the card that asked is open where it was asked, whoever closes it there", () => {
    const f = fixture();
    const counted: number[] = [];
    const patchTask = f.store.patchTask;
    f.store.patchTask = (botId, threadId, patch) => { if (patch.unread) counted.push(f.team.inbox.openAsks(threadId)); return patchTask(botId, threadId, patch); };
    const approval = asked(f, "rep-shared", "req-1");
    const choice = asked(f, "rep-weekly", "req-2", question("req-2"));
    const inbox = f.inboxOf(BEN).threadId;
    expect(counted, "the inbox goes out to Ben with each new ask already counted").toEqual([1, 2]);
    expect(f.team.inbox.openAsks(inbox)).toBe(2);
    expect(f.team.inbox.wire(inbox)).toEqual({ inbox: true, openAsks: 2, inboxChangedAt: expect.any(Number) });
    f.store.patchMessage("rep-shared", approval.id, { card: { ...card("req-1"), answered: "allow" } });
    expect(f.team.inbox.openAsks(inbox), "approved where it was asked").toBe(1);
    expect(f.changed).toEqual([inbox]);
    f.store.patchMessage("rep-weekly", choice.id, { card: { ...question("req-2"), dismissed: true } });
    expect(f.team.inbox.openAsks(inbox), "closed without an answer").toBe(0);
    expect(f.team.inbox.wire(inbox)).toEqual({ inbox: true, inboxChangedAt: expect.any(Number) });
    expect(f.lines(inbox).map((row) => row.card)).toEqual([expect.objectContaining({ answered: "allow" }), expect.objectContaining({ dismissed: true })]);
    expect(f.team.inbox.wire("rep-shared"), "only the inbox says it is one").toEqual({});
  });


  it("keeps what is still open after a restart, and nothing that was settled", () => {
    const f = fixture();
    const settled = asked(f, "rep-shared", "req-1");
    asked(f, "rep-weekly", "req-2");
    f.store.patchMessage("rep-shared", settled.id, { card: { ...card("req-1"), answered: "deny", dismissed: true } });
    f.restart();
    const inbox = f.inboxOf(BEN).threadId;
    expect(f.team.inbox.openAsks(inbox)).toBe(1);
    f.store.patchMessage("rep-weekly", f.lines("rep-weekly")[0]!.id, { card: { ...card("req-2"), answered: "allow" } });
    expect(f.team.inbox.openAsks(inbox), "the copy still follows the card after the restart").toBe(0);
    expect(f.lines(inbox)[1]!.card).toMatchObject({ answered: "allow" });
  });

  it("closes the copy of an ask whose conversation is gone, so nothing in the inbox waits on a card no one can answer", () => {
    const f = fixture();
    asked(f, "rep-shared", "req-1");
    const inbox = f.inboxOf(BEN).threadId;
    f.deleteThread("rep-shared");
    expect(f.lines(inbox)[0]!.card).toMatchObject({ answered: "unavailable", dismissed: true });
    expect(f.team.inbox.openAsks(inbox)).toBe(0);
    expect(f.changed).toEqual([inbox]);
  });

});


describe("the inbox itself", () => {
  it("becomes the chat the person's brief was in, and moves when another bot becomes their DmzBot", () => {
    const f = fixture();
    const chief = f.bots.find((bot) => bot.id === "bens-chief")!;
    chief.tasks.push({ threadId: "brief-chat", title: "Brief" });
    f.starters.set("brief-chat", key(BEN.email));
    expect(f.inboxOf(BEN)).toMatchObject({ threadId: "brief-chat" });
    expect(chief.tasks.find((task) => task.threadId === "brief-chat")!.title).toBe("Inbox");
    expect(f.team.inbox.personOf("brief-chat")).toBe(key(BEN.email));
    const reporter = f.bots.find((bot) => bot.id === "reporter")!;
    reporter.defaultBot = chief.defaultBot;
    delete chief.defaultBot;
    expect(f.team.inbox.personOf("brief-chat")).toBeNull();
    expect(f.inboxOf(BEN).bot.id).toBe("reporter");
    expect(JSON.parse(readFileSync(join(f.dataDir, PERSON_INBOX_FILE), "utf8")).homes[key(BEN.email)].botId).toBe("reporter");
  });

});

describe("why a line is here", () => {
  it("follows what a kept line says now: a share, then a message in the same conversation", () => {
    const f = fixture();
    const person = key(BEN.email);
    const line = { kind: "message" as const, from: { name: "Cleo", email: CLEO.email }, origin: { botId: "scout", threadId: "scout-main" }, title: "Cleo", notify: "mention" as const };
    expect(f.team.inbox.keepOne(person, { ...line, reason: "shared", text: "Cleo shared “Launch” with you." })?.created).toBe(true);
    expect(f.team.inbox.view(person)!.rows).toEqual([expect.objectContaining({ reason: "shared" })]);
    expect(f.team.inbox.keepOne(person, { ...line, text: "Cleo wrote in “Launch”." })?.created).toBe(false);
    const [row] = f.team.inbox.view(person)!.rows;
    expect(row).toMatchObject({ text: "Cleo wrote in “Launch”." });
    expect(row!.reason).toBeUndefined();
  });
});

describe("a notice that ends by itself", () => {
  const out = { kind: "notice" as const, from: { name: "DmzBot" }, text: "Channel “Sales” has been out for ten minutes.", title: "Channel “Sales” is out", notify: "incident" as const };
  const rows = (f: ReturnType<typeof fixture>) => f.team.inbox.view(key(BEN.email))!.rows.map(({ kind, tab, unread }) => ({ kind, tab, unread }));

  it("arrives once while what it is about goes on, even if the server starts again", () => {
    const f = fixture(), ben = key(BEN.email);
    expect(f.team.inbox.tellOnce(ben, "channel:one", out)).not.toBeNull();
    expect(f.team.inbox.tellOnce(ben, "channel:one", out)).toBeNull();
    f.restart();
    expect(f.team.inbox.tellOnce(ben, "channel:one", out)).toBeNull();
    expect(rows(f)).toEqual([{ kind: "notice", tab: "info", unread: true }]);
    expect(f.notified).toEqual([expect.objectContaining({ kind: "incident", title: out.title, forPerson: ben })]);
    expect(f.team.inbox.tellOnce(ben, "channel:two", out), "another channel").not.toBeNull();
    expect(f.team.inbox.tellOnce(key(CLEO.email), "channel:one", out), "another person").not.toBeNull();
  });

  it("does not come back because the person marked it done", () => {
    const f = fixture(), ben = key(BEN.email), told = f.team.inbox.tellOnce(ben, "channel:one", out)!;
    f.team.inbox.markDone(ben, told.id);
    expect(f.team.inbox.tellOnce(ben, "channel:one", out)).toBeNull();
  });

  it("is done for everyone told, with no word to anyone, once it is over, and may be told again the next time", () => {
    const f = fixture(), ben = key(BEN.email), cleo = key(CLEO.email);
    f.team.inbox.tellOnce(ben, "channel:one", out);
    f.team.inbox.tellOnce(cleo, "channel:one", out);
    f.team.inbox.tellOnce(ben, "channel:two", out);
    f.restart();
    const before = f.notified.length, changed = f.changed.length;
    f.team.inbox.over("channel:one");
    expect(rows(f).map(({ tab, unread }) => [tab, unread])).toEqual([["info", true], ["done", false]]);
    expect(f.team.inbox.view(cleo)!.rows.map(({ tab }) => tab)).toEqual(["done"]);
    expect(f.notified).toHaveLength(before);
    expect(f.changed.length).toBe(changed + 2);
    f.team.inbox.over("channel:one");
    expect(f.changed.length, "nothing left to end").toBe(changed + 2);
    expect(f.team.inbox.tellOnce(ben, "channel:one", out)).not.toBeNull();
  });
});

describe("what a note between two people's bots asks of the inbox", () => {
  const note = { kind: "message" as const, from: { name: "Ana" }, text: "Ana: the report", title: "Note from Ana", notify: "mention" as const };

  it("says whether a line was marked done", () => {
    const f = fixture();
    const item = f.team.inbox.deliver(key(BEN.email), note)!;
    expect(f.team.inbox.done(key(BEN.email), item.id)).toBe(false);
    f.team.inbox.markDone(key(BEN.email), item.id);
    expect(f.team.inbox.done(key(BEN.email), item.id)).toBe(true);
    expect(f.team.inbox.done(key(CLEO.email), item.id)).toBe(false);
  });

  it("drops the words of a conversation's lines before it is deleted", () => {
    const f = fixture();
    const item = f.team.inbox.deliver(key(BEN.email), note)!;
    const kept = () => readFileSync(join(f.dataDir, PERSON_INBOX_FILE), "utf8");
    expect(kept()).toContain("the report");
    f.team.inbox.forgetThreads([item.threadId]);
    expect(kept()).not.toContain("the report");
    expect(kept()).not.toContain("Ana");
  });
});
