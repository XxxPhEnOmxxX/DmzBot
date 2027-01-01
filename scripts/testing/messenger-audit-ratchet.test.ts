// The identity audit is kept for twelve months and exported, and people outside the company write to its channels: no
// text of a messenger (a message, a sender's name or address, what the service answered) goes into a line's details.
// Nobody can tell such a text by its shape, so each value the channels record is listed here with what it is.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);

/** What a line's details may be made of, as it is written in the code. Add one only if none of it came by a channel. */
const ALLOWED: Record<string, string> = {
  "...channelNamed(at)": "the channel's name as its administrator wrote it, without phone numbers, and its id",
  "...channelNamed(channel)": "the same",
  "channelNamed(channel)": "the same",
  "...(through && { details: channelNamed(through) })": "the same, when the channel's administration undid a link; nothing when its person did",
  "channelNamed({ id, name })": "the same, read by the command that signs the channels out",
  'channelNamed(messengers.channel(id) ?? { id, name: "" })': "the same, also for a channel that is gone",
  '...channelNamed(messengers.channel(channel) ?? { id: channel, name: "" })': "the same",
  "bot: nameOf(bot) ?? bot": "a bot of the company, by name",
  "botId: bot": "its id",
  "bot: nameOf(from) ?? from": "the bot that had the conversation, by name",
  "botId: from": "its id",
  "to: nameOf(to) ?? to": "the bot that has it now, by name",
  "toId: to": "its id",
  "...details": "what `record` was given, checked at each of its calls",
  "...named(to)": "a bot of the company, by name and id",
  "...named(link.to)": "the same",
  "named(link.to)": "the same",
  "named({ bot: botId }, name)": "the same, for a bot being removed",
  "group": "the channels' own id of a group, made up here: never its name nor the service's id",
  "group: id": "the same",
  "...(asked ? { member: asked.member } : {})": "the server's own number of a member within that group, counted here as each first wrote there: never their name, phone nor the service's id",
  "mode": "a word of ours: how the bot takes part in a group",
  "bots: bots.length": "how many",
  "connections: marked.length": "how many",
  "connections: tools.length": "how many",
  "count: next.length": "how many",
  'changed: "initiative"': "a word of ours",
  'changed: "presentation"': "a word of ours",
  'changed: "found"': "a word of ours",
  'reason: "responsible"': "a word of ours",
  "how": "a word of ours: how the person was linked",
  'how: "again"': "a word of ours: the person said again that an account is theirs",
  "kind": "a word of ours: the service",
  "kind: at.kind": "the same",
  'permissions: permissions.join(", ")': "words of ours",
  "strangers": "a word of ours: what an outside contact may do",
  'changed: changed.join(", ")': "words of ours: the names of what changed",
  'changed: ["connection", ...(same(settings, at.settings) ? [] : ["settings"]), ...(at.on ? [] : ["on"])].join(", ")': "words of ours",
  'changed: "on"': "a word of ours",
  '...(accepted ? { risk: "accepted" } : {})': "a word of ours: who connected accepted the risk the service puts on the account",
  'changed: "responsible"': "a word of ours",
  "...named(made)": "the server's own id of a trigger, its kind in a word of ours, and its bot by name and id: never its name nor what it waits for",
  "...named(was)": "the same",
  '...(idleHours === link.idleHours ? {} : { idleHours: idleHours ?? "default" })': "a number of hours the administrator chose, or a word of ours",
  "...startsNamed({ permissions, start })": "words of ours, and a number the administrator chose: who may have the bot start a conversation",
  "...startsNamed(next)": "the same",
  'reason: "policy"': "a word of ours",
  "...at(channel)": "the channel's name and id, as above",
  "...at(link.channel)": "the same",
  "...botAt(bot)": "a bot of the company, by name and id",
  "...linked(link)": "the same, or that it is each person's own",
  "link: entry.link": "the channels' own id of a link",
  "link: link.id": "the same",
  "start": "the channels' own id of what a bot started",
  "start: entry.start": "the same",
  "contact": "the channels' own id of a contact, made up here: never their name, phone nor the service's id",
  "...(contact === null ? {} : { contact })": "the same, when there is one",
  "fresh": "whether they had never written",
  "...(relation ? { relation } : {})": "a word of ours, picked from two on the card: how who ordered it knows them",
  "way: origin.way": "a word of ours: an order, an automation or the bot itself",
  "...sourceOf(origin)": "the server's own id of the automation or of what the bot owed",
  "result: entry.state": "a word of ours: sent or failed",
  "...(entry.why ? { why: entry.why } : {})": "a word of ours: why it did not go",
  'to: typeof next === "string" ? next : next.only.join(", ")': "the company's policy: a word of ours, or ids of people",
};

/** The parts of a list, split at the commas that are not inside anything. */
function parts(list: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", from = 0;
  for (let at = 0; at < list.length; at += 1) {
    const one = list[at]!;
    if (quote) { if (one === "\\") at += 1; else if (one === quote) quote = ""; continue; }
    if (`"'\``.includes(one)) quote = one;
    else if ("([{".includes(one)) depth += 1;
    else if (")]}".includes(one)) { depth -= 1; if (depth < 0) { list = list.slice(0, at); break; } }
    else if (one === "," && depth === 0) { out.push(list.slice(from, at)); from = at + 1; }
  }
  return [...out, list.slice(from)].map((one) => one.trim().replace(/\s+/g, " ")).filter(Boolean);
}
/** What each call of the audit in this code puts in the details. */
function recorded(code: string): string[] {
  const found: string[] = [];
  const inside = (value: string) => (value.startsWith("{") && value.endsWith("}") ? parts(value.slice(1, -1)) : [value]);
  for (const call of code.matchAll(/\b(appendAudit|recordAudit|record)\(/g)) {
    if (/function\s+$/.test(code.slice(0, call.index))) continue;
    const given = parts(code.slice(call.index + call[0].length));
    if (call[1] === "record") { if (given[3]) found.push(...inside(given[3])); continue; }
    const entry = given[call[1] === "recordAudit" ? 0 : 1] ?? "";
    if (!entry.startsWith("{")) { found.push(entry); continue; }
    for (const field of parts(entry.slice(1, -1))) {
      if (/^details\s*:/.test(field)) found.push(...inside(field.replace(/^details\s*:\s*/, "")));
      else if (!/^(?:actor|event|target|ipPrefix)\b/.test(field)) found.push(field);
    }
  }
  return found;
}

const sources = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "server"], { cwd: ROOT, encoding: "utf8" })
  .split("\n").filter((file) => file.endsWith(".ts") && !file.includes(".test.") && !file.includes("/testing/"));
const read = (file: string) => readFileSync(new URL(file, ROOT), "utf8");
/** The channels' own files, and any other that records one of their events. */
const ours = sources.filter((file) => /messenger/i.test(file) || read(file).includes('"agents.messenger-'));

describe("what the channels write to the audit", () => {
  it("is only what is listed here, with none of a messenger's text", () => {
    const all = ours.flatMap((file) => recorded(read(file)).map((value) => ({ file, value })));
    expect(all.filter(({ value }) => !Object.hasOwn(ALLOWED, value))).toEqual([]);
    expect(Object.keys(ALLOWED).filter((value) => !all.some((one) => one.value === value)), "listed, and no longer recorded").toEqual([]);
  });

  it("is seen whatever way it is written", () => {
    expect(recorded('appendAudit(db, { actor: by, event: "agents.messenger-changed", details: { ...channelNamed(at), text: message.text, "a, b": f(1, 2) } }, now());')).toEqual(["...channelNamed(at)", "text: message.text", '"a, b": f(1, 2)']);
    expect(recorded("appendAudit(db, { actor, event, details }, now())")).toEqual(["details"]);
    expect(recorded("appendAudit(db, entry)")).toEqual(["entry"]);
    expect(recorded("recordAudit({ actor, event, details: { text: message.text } })")).toEqual(["text: message.text"]);
    expect(recorded("appendAudit(db, { ...entry, details: sender })")).toEqual(["...entry", "sender"]);
    expect(recorded('record(by, "agents.messenger-changed", at, { name: sender.name })')).toEqual(["name: sender.name"]);
    expect(recorded('record(by, "agents.messenger-changed", at)')).toEqual([]);
  });
});
