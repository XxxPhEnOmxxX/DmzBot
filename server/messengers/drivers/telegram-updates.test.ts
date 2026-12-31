import { describe, expect, it } from "vitest";

import { readUpdate, UPDATE_TYPES } from "./telegram-updates.ts";

const BOT = { id: 900, username: "caixa_bot" }, AT = 1_798_400_000, MB = 1024 * 1024;
const lia = { id: 7, is_bot: false, first_name: "Lia", last_name: "Souza", username: "lia" };
const direct = { id: 7, type: "private", first_name: "Lia" }, group = { id: -100123, type: "supergroup", title: "Plantão" };
const message = (more: object, chat: object = direct) => ({ update_id: 40, message: { message_id: 5, date: AT, chat, from: lia, ...more } });
const read = (update: unknown) => readUpdate(update, BOT);
const news = (update: unknown) => { const one = read(update); expect(one.is).toBe("news"); return one.is === "news" ? one.message : null!; };
const PLAIN = { is: "message", id: "5", at: AT * 1000, conversation: { id: "900:7", kind: "direct" }, from: { id: "7", name: "Lia Souza" }, forwarded: false, mentioned: false, ownNumber: false };

describe("a message", () => {
  it("comes with who, where and when, and nothing it does not have", () => {
    expect(news(message({ text: "Olá" }))).toEqual({ ...PLAIN, text: "Olá" });
    expect(news(message({ text: "Olá" }, group))).toEqual({ ...PLAIN, text: "Olá", conversation: { id: "900:-100123", kind: "group", name: "Plantão" } });
    expect(news(message({ text: "x", from: { id: 7, is_bot: false, first_name: "", username: "lia" } })).from).toEqual({ id: "7", name: "lia" });
    expect(news(message({ text: "x", from: { id: 7, is_bot: false } })).from).toEqual({ id: "7" });
  });

  it("shows where a hidden address leads", () => {
    expect(news(message({ text: "veja aqui", entities: [{ type: "text_link", offset: 5, length: 4, url: "https://evil.test/" }] }))).toMatchObject({ text: "veja aqui (https://evil.test/)" });
    expect(news(message({ photo: [{ file_id: "f", width: 1, height: 1 }], caption: "aqui", caption_entities: [{ type: "text_link", offset: 0, length: 4, url: "https://evil.test/" }] }))).toMatchObject({ text: "aqui (https://evil.test/)" });
  });

  it("brings the token of a start link in place of its text, and only from a direct conversation", () => {
    const started = news(message({ text: "/start Ab_9-x" }));
    expect(started).toEqual({ ...PLAIN, startToken: "Ab_9-x" });
    for (const text of ["/start", "/start a b", `/start ${"x".repeat(65)}`, "/start é", "/starts abc", "diga /start abc"]) expect(news(message({ text })), text).toEqual({ ...PLAIN, text });
    expect(news(message({ text: "/start abc" }, group))).not.toHaveProperty("startToken");
  });

  it("says what it answers, its album, and whether the bot was called by name", () => {
    expect(news(message({ text: "sim", reply_to_message: { message_id: 3 }, media_group_id: "a1" }))).toEqual({ ...PLAIN, text: "sim", replyTo: "3", album: "a1" });
    const called = (text: string, entity: object) => (news(message({ text, entities: [entity] }, group)) as { mentioned: boolean }).mentioned;
    expect(called("👋 @Caixa_Bot oi", { type: "mention", offset: 3, length: 10 })).toBe(true);
    expect(called("/ajuda@caixa_bot", { type: "bot_command", offset: 0, length: 16 })).toBe(true);
    expect(called("Caixa, oi", { type: "text_mention", offset: 0, length: 5, user: { id: 900 } })).toBe(true);
    expect(called("@outro_bot oi", { type: "mention", offset: 0, length: 10 })).toBe(false);
    expect(called("@caixa_bot oi", { type: "code", offset: 0, length: 10 })).toBe(false);
    expect(news(message({ photo: [{ file_id: "f", width: 1, height: 1 }], caption: "@caixa_bot veja", caption_entities: [{ type: "mention", offset: 0, length: 10 }] }, group))).toMatchObject({ mentioned: true });
  });

  it("says that it was not written by who sent it: passed on, or made by another bot", () => {
    for (const more of [{ forward_origin: { type: "hidden_user" } }, { is_automatic_forward: true }, { via_bot: { id: 5, is_bot: true } }]) {
      expect(news(message({ text: "x", ...more })), JSON.stringify(more)).toMatchObject({ forwarded: true });
      expect(news(message({ voice: { file_id: "v" }, ...more }))).toMatchObject({ forwarded: true });
    }
  });

  it("brings each file by its kind", () => {
    const media = (more: object) => (news(message(more)) as { media?: unknown }).media;
    expect(media({ voice: { file_id: "v", file_size: 9, mime_type: "audio/ogg", duration: 2 } })).toEqual([{ ref: "v", kind: "voice", bytes: 9, mime: "audio/ogg" }]);
    expect(media({ audio: { file_id: "a", file_name: "m.mp3", mime_type: "audio/mpeg" } })).toEqual([{ ref: "a", kind: "audio", mime: "audio/mpeg", name: "m.mp3" }]);
    expect(media({ document: { file_id: "d", file_size: 25 * MB, file_name: "x.pdf" } })).toEqual([{ ref: "d", kind: "document", bytes: 25 * MB, name: "x.pdf" }]);
    expect(media({ animation: { file_id: "g" }, document: { file_id: "g" } })).toEqual([{ ref: "g", kind: "document" }]);
    expect(media({ video: { file_id: "w", mime_type: "video/mp4" } })).toEqual([{ ref: "w", kind: "document", mime: "video/mp4" }]);
    expect(media({ video_note: { file_id: "n" } })).toEqual([{ ref: "n", kind: "document" }]);
    expect(media({ photo: [{ file_id: "s", width: 90, height: 60, file_size: 5 }, { file_id: "l", width: 1280, height: 900, file_size: 9 * MB }, { file_id: "xl", width: 5000, height: 4000, file_size: 21 * MB }] })).toEqual([{ ref: "l", kind: "image", bytes: 9 * MB, mime: "image/jpeg" }]);
  });

  it("says that it came with something not read here, and keeps what can be read", () => {
    for (const [field, kind] of [["sticker", "sticker"], ["location", "location"], ["venue", "location"], ["contact", "contact"], ["poll", "poll"], ["dice", "other"], ["story", "other"], ["rich_message", "other"], ["something_new", "other"]]) {
      expect(news(message({ [field!]: { file_id: "f" } })), field).toEqual({ ...PLAIN, unsupported: kind });
    }
    expect(news(message({ venue: {}, location: {}, }))).toMatchObject({ unsupported: "location" });
    expect(news(message({ paid_media: {}, caption: "veja" }))).toEqual({ ...PLAIN, text: "veja", unsupported: "other" });
    expect(news(message({ voice: "?" }))).toEqual({ ...PLAIN, unsupported: "other" });
    expect(news({ update_id: 1, message: { message_id: 5, chat: direct, from: lia, text: 3 } })).toMatchObject({ id: "5", unsupported: "other", at: expect.any(Number) });
  });
});

describe("what has nobody's word in it", () => {
  it("is nothing: another bot, a channel, someone in the name of a group, and what the group itself tells", () => {
    for (const update of [
      message({ text: "x", from: { id: 5, is_bot: true, first_name: "B" } }), message({ text: "x" }, { id: -5, type: "channel", title: "C" }),
      message({ text: "x", sender_chat: { id: -100123, type: "supergroup" }, from: { id: 1087968824, is_bot: true } }), message({ text: "x", sender_chat: { id: -9, type: "channel" } }, group),
      ...["new_chat_members", "left_chat_member", "new_chat_title", "pinned_message", "forum_topic_created", "video_chat_ended", "message_auto_delete_timer_changed", "group_chat_created", "giveaway_created", "chat_background_set"].map((field) => message({ [field]: {} }, group)),
    ]) expect(read(update), JSON.stringify(update)).toEqual({ is: "nothing" });
  });
});

describe("an edit", () => {
  const edited = (more: object) => ({ update_id: 41, edited_message: { message_id: 5, date: AT, edit_date: AT + 60, chat: direct, from: lia, ...more } });

  it("has an id of its own, and says of which message", () => {
    expect(news(edited({ text: "Olá!" }))).toEqual({ is: "edit", id: "e41", of: "5", text: "Olá!", at: (AT + 60) * 1000, conversation: PLAIN.conversation, from: PLAIN.from });
    expect(news(edited({ caption: "foto" }))).toMatchObject({ is: "edit", text: "foto" });
  });

  it("is nothing when no word was changed by someone", () => {
    expect(read(edited({ text: "Olá", edit_date: undefined }))).toEqual({ is: "nothing" });
    expect(read(edited({ location: {} }))).toEqual({ is: "nothing" });
    expect(read(edited({ text: "Olá", from: { id: 5, is_bot: true } }))).toEqual({ is: "nothing" });
  });
});

describe("a tap on a button", () => {
  const long = "Remarcar para a próxima segunda-feira ".repeat(6).slice(0, 200);
  const question = { message_id: 30, date: AT, chat: direct, from: { id: 900, is_bot: true }, text: "Qual?", reply_markup: { inline_keyboard: [[{ text: "Sim", callback_data: "0" }], [{ text: long, callback_data: "1" }]] } };
  const tap = (more: object = {}) => ({ update_id: 50, callback_query: { id: "q1", from: { ...lia, language_code: "pt-br" }, message: question, data: "1", ...more } });

  it("is the choice whole, as the button shows it, with the question it answers", () => {
    const before = Date.now(), got = read(tap());
    expect(got).toEqual({ is: "news", tap: { query: "q1", language: "pt-br", chosen: { text: long, chat: 7, message: 30, alone: true } }, message: { ...PLAIN, id: "c30:7:1", at: expect.any(Number), choice: long, replyTo: "30" } });
    expect(got.is === "news" && got.message.at).toBeGreaterThanOrEqual(before);
  });

  it("is the same news when tapped again, and another from someone else or on another choice", () => {
    const idOf = (more: object) => news(tap(more)).id;
    expect(idOf({ id: "q2" })).toBe(idOf({}));
    expect(new Set([idOf({}), idOf({ data: "0" }), idOf({ from: { id: 8, is_bot: false } })]).size).toBe(3);
  });

  it("in a group belongs to several people", () => {
    expect(read(tap({ message: { ...question, chat: group } }))).toMatchObject({ is: "news", tap: { chosen: { alone: false } }, message: { conversation: { id: "900:-100123", kind: "group" } } });
  });

  it("chooses nothing by a place that is not there, by odd data or on a message that is not there or not the bot's", () => {
    const messages = [undefined, { ...question, date: 0, text: undefined, reply_markup: undefined }, { ...question, from: { id: 5, is_bot: true } }, { ...question, reply_markup: { inline_keyboard: "x" } }, { ...question, message_id: "30" }, { ...question, chat: { id: "x" } }];
    for (const more of [...["2", "-1", "01", "1.0", "1e0", " 1", "", "x", 1, null, undefined, "99999999999"].map((data) => ({ data })), ...messages.map((message) => ({ message })), { message: undefined, inline_message_id: "i" }]) {
      expect(read(tap(more)), JSON.stringify(more)).toEqual({ is: "nothing", tap: { query: "q1", language: "pt-br" } });
    }
    expect(read(tap({ message: { ...question, reply_markup: { inline_keyboard: [[{ text: "Site", url: "https://a.test", callback_data: undefined }], [{ text: "Outro", callback_data: "7" }]] } }, data: "1" }))).toMatchObject({ is: "nothing" });
  });

  it("without who tapped or what to answer it by, is unreadable", () => {
    expect(read(tap({ from: undefined }))).toEqual({ is: "unreadable", type: "callback_query" });
    expect(read(tap({ id: undefined }))).toEqual({ is: "unreadable", type: "callback_query" });
  });
});

describe("the bot in a group", () => {
  const HERE = { id: "900:-100123", kind: "group", name: "Plantão" }, member = { status: "member" }, muted = { status: "restricted", is_member: true, can_send_messages: false };
  const changed = (was: object, is: object, chat: object = group) => ({ update_id: 42, my_chat_member: { chat, from: lia, date: AT, old_chat_member: was, new_chat_member: is } });
  const told = (update: unknown, bot: Parameters<typeof readUpdate>[1] = BOT) => { const one = readUpdate(update, bot); return one.is === "news" ? [one.message, ...one.besides ?? []] : one.is; };
  const by = { at: AT * 1000, conversation: HERE, from: PLAIN.from };

  it("is told of when it enters, and then of what it may do there", () => {
    expect(told(changed({ status: "left" }, member))).toEqual([{ ...by, is: "joined", bot: true, id: "j42" }, { ...by, is: "group", id: "g42", reads: "mentioned", writes: true }]);
    for (const is of [{ status: "administrator" }, { status: "creator" }, muted]) expect(told(changed({ status: "kicked" }, is)), JSON.stringify(is)).toMatchObject([{ is: "joined" }, { is: "group" }]);
  });

  it("is told of when it is out, whoever did it", () => {
    for (const is of [{ status: "left" }, { status: "kicked" }, { status: "restricted", is_member: false }]) expect(told(changed(member, is)), JSON.stringify(is)).toEqual([{ ...by, is: "left", id: "l42" }]);
    const alone = changed(member, { status: "left" });
    expect(told({ ...alone, my_chat_member: { ...alone.my_chat_member, from: undefined } }), "it is not lost for not saying who").toMatchObject([{ is: "left", from: { id: "900" } }]);
  });

  it("reads all as an administrator, or where its privacy mode is off, and writes unless it is kept from it", () => {
    const may = (is: object, bot?: Parameters<typeof readUpdate>[1]) => told(changed(member, is), bot);
    expect(may({ status: "administrator" })).toEqual([{ ...by, is: "group", id: "g42", reads: "all", writes: true }]);
    expect(may(member)).toMatchObject([{ reads: "mentioned", writes: true }]);
    expect(may(muted)).toMatchObject([{ reads: "mentioned", writes: false }]);
    expect(may({ ...muted, can_send_messages: undefined }), "what is not said is not allowed").toMatchObject([{ writes: false }]);
    expect(may({ ...muted, can_send_messages: true }, { ...BOT, readsAll: true })).toMatchObject([{ reads: "all", writes: true }]);
  });

  it("is nothing of a group when it never was in it, or it is a person's block or a channel", () => {
    for (const [was, is, chat] of [[{ status: "left" }, { status: "restricted", is_member: false }], [{ status: "left" }, { status: "kicked" }], [{}, {}], [{ status: "kicked" }, member, direct], [{ status: "left" }, { status: "administrator" }, { id: -5, type: "channel" }]] as const) {
      expect(told(changed(was, is, chat)), JSON.stringify([was, is])).toBe("nothing");
    }
  });

  it("goes on under another id: the same news from both sides, and none from an id that is not one", () => {
    const old = { id: -55, type: "group", title: "Plantão" }, moved = { is: "moved", id: "v-100123", to: "900:-100123", at: AT * 1000, conversation: { id: "900:-55", kind: "group", name: "Plantão" }, from: { id: "900" } };
    const telegramItself = { id: 1087968824, is_bot: true, first_name: "Group" };
    expect(told(message({ migrate_to_chat_id: -100123, from: telegramItself, sender_chat: old }, old))).toEqual([moved]);
    expect(told(message({ migrate_from_chat_id: -55, from: telegramItself, sender_chat: group }, group))).toEqual([moved]);
    for (const [more, chat] of [[{ migrate_to_chat_id: "x" }, old], [{ migrate_to_chat_id: 7 }, old], [{ migrate_from_chat_id: 7 }, group], [{ migrate_to_chat_id: -55 }, old], [{ migrate_to_chat_id: -100123 }, direct]] as const) expect(told(message(more, chat)), JSON.stringify(more)).toBe("nothing");
  });

  it("gets what a message answers apart from its words, and only in a group", () => {
    const otto = { id: 8, is_bot: false, first_name: "Otto" }, earlier = { message_id: 3, date: AT, chat: group, from: otto, text: "pague aqui", entities: [{ type: "text_link", offset: 6, length: 4, url: "https://evil.test/" }] };
    const quoted = (reply: object, chat: object = group) => { const one = news(message({ text: "certo?", reply_to_message: reply }, chat)); return [one.is === "message" && one.replyTo, one.is === "message" && one.quoted, one.is === "message" && one.text]; };
    expect(quoted(earlier)).toEqual(["3", { from: { id: "8", name: "Otto" }, text: "pague aqui (https://evil.test/)" }, "certo?"]);
    expect(quoted({ ...earlier, text: undefined, entities: undefined, caption: "nota", document: { file_id: "d", file_name: "n.pdf" } })).toEqual(["3", { from: { id: "8", name: "Otto" }, text: "nota", media: [{ ref: "d", kind: "document", name: "n.pdf" }] }, "certo?"]);
    expect(quoted({ ...earlier, sender_chat: { id: -9, type: "channel" } })[1], "in the name of a channel, nobody says who it was").toEqual({ text: "pague aqui (https://evil.test/)" });
    expect(quoted({ message_id: 3 })).toEqual(["3", undefined, "certo?"]);
    expect(quoted(earlier, direct)).toEqual(["3", undefined, "certo?"]);
    // In a topic, what answers nobody comes as an answer to the topic's own beginning.
    expect(quoted({ message_id: 3, date: AT, chat: group, from: otto, forum_topic_created: { name: "T" } })).toEqual([undefined, undefined, "certo?"]);
  });
});

describe("what has another shape", () => {
  it("is unreadable, by its type alone, without who wrote it", () => {
    for (const [update, type] of [
      [{ update_id: 1, message: { message_id: 5, date: AT, chat: direct, text: "secret" } }, "message"], [message({ from: { id: "7" } }), "message"], [message({}, { id: "x", type: "private" }), "message"],
      [message({ message_id: null }), "message"], [message({}, { id: 7, type: "new kind" }), "message"], [{ update_id: 1, message: "secret" }, "message"], [{ update_id: 1, edited_message: {} }, "edited_message"], [{ update_id: 1, my_chat_member: [] }, "my_chat_member"],
      [{ update_id: 1, "a secret name": 1 }, "other"], [null, "other"], ["secret", "other"],
    ] as const) expect(read(update), JSON.stringify(update)).toEqual({ is: "unreadable", type });
  });

  it("never throws, whatever is missing or changed", () => {
    const whole = [
      message({ text: "Olá @caixa_bot", entities: [{ type: "mention", offset: 4, length: 10 }], reply_to_message: { message_id: 3 }, media_group_id: "a", forward_origin: {} }, group), message({ photo: [{ file_id: "f", width: 1, height: 1, file_size: 1 }], caption: "x", caption_entities: [{ type: "text_link", offset: 0, length: 1, url: "https://a.test" }] }),
      message({ voice: { file_id: "v", file_size: 1, mime_type: "audio/ogg" } }), { update_id: 9, edited_message: { message_id: 5, date: AT, edit_date: AT, chat: direct, from: lia, text: "x" } },
      { update_id: 9, my_chat_member: { chat: group, from: lia, date: AT, old_chat_member: { status: "left" }, new_chat_member: { status: "member" } } },
      message({ migrate_to_chat_id: -100123 }, { id: -55, type: "group", title: "G" }), message({ text: "x", reply_to_message: { message_id: 3, from: lia, text: "y", entities: [{ type: "bold", offset: 0, length: 1 }] } }, group),
      { update_id: 9, callback_query: { id: "q", from: lia, data: "0", message: { message_id: 5, date: AT, chat: direct, text: "?", reply_markup: { inline_keyboard: [[{ text: "Sim", callback_data: "0" }]] } } } },
    ];
    let seed = 7;
    // The low bits of such a draw go round in a short circle.
    const draw = (below: number) => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 65_536 % below | 0;
    const odd = [undefined, null, 0, -1, 1.5, NaN, 9e12, "", "x", true, [], {}, [null], { id: null }, 2 ** 60];
    const seen = new Set<string>();
    for (let round = 0; round < 500; round += 1) {
      const one = structuredClone(whole[draw(whole.length)]) as Record<string, unknown>, places: [Record<string, unknown>, string][] = [];
      const walk = (value: unknown) => { if (value && typeof value === "object") for (const key of Object.keys(value)) { places.push([value as Record<string, unknown>, key]); walk((value as Record<string, unknown>)[key]); } };
      walk(one);
      for (let times = 1 + draw(3); times > 0; times -= 1) { const [at, key] = places[draw(places.length)]!; const value = draw(odd.length + 1); if (value === odd.length) delete at[key]; else at[key] = odd[value]; }
      const got = read(one);
      seen.add(got.is);
      if (got.is === "news") { expect(new Date(got.message.at).toISOString(), JSON.stringify(one)).toMatch(/^20/); expect(got.message.conversation.id).toMatch(/^900:-?\d+$/); expect(got.message.from.id).toMatch(/^\d+$/); }
    }
    expect([...seen].sort()).toEqual(["news", "nothing", "unreadable"]);
  });
});

describe("someone who comes into a group", () => {
  const HERE = { id: "900:-100123", kind: "group", name: "Plantão" }, member = { status: "member" }, gone = { status: "left" };
  const person = (id: number, more: object = {}) => ({ id, is_bot: false, first_name: `P${id}`, ...more });
  const told = (update: unknown) => { const one = readUpdate(update, BOT); return one.is === "news" ? [one.message, ...one.besides ?? []] : one; };
  const added = (who: object[], more: object = {}) => ({ update_id: 50, message: { message_id: 8, date: AT, chat: group, from: lia, new_chat_members: who, ...more } });
  const changed = (was: object, is: object, user: object = person(7)) => ({ update_id: 51, chat_member: { chat: group, from: lia, date: AT, old_chat_member: { user, ...was }, new_chat_member: { user, ...is } } });
  const joined = (id: string, who: number) => ({ is: "joined", bot: false, id, at: AT * 1000, conversation: HERE, from: { id: String(who), name: `P${who}` } });

  it("is asked for", () => expect(UPDATE_TYPES).toContain("chat_member"));

  it("is one news each, of who came and not of who added them", () => {
    expect(told(added([person(7), person(8), person(9)]))).toEqual([joined("n8:7", 7), joined("n8:8", 8), joined("n8:9", 9)]);
    expect(told(added([person(7)], { sender_chat: { id: -100123, type: "supergroup" }, from: { id: 1087968824, is_bot: true } })), "added by an anonymous administrator").toEqual([joined("n8:7", 7)]);
  });

  it("is never a bot, this one included", () => {
    expect(told(added([person(900, { is_bot: true }), person(7), person(5, { is_bot: true })]))).toEqual([joined("n8:7", 7)]);
    expect(told(added([person(900, { is_bot: true })]))).toEqual({ is: "nothing" });
    for (const id of [900, 5]) expect(told(changed(gone, member, person(id, { is_bot: true })))).toEqual({ is: "nothing" });
  });

  it("is told of by the change of what they are there too, with an id of its own", () => {
    expect(told(changed(gone, member))).toEqual([joined("j51", 7)]);
    expect(told(changed({ status: "kicked" }, { status: "restricted", is_member: true }))).toEqual([joined("j51", 7)]);
  });

  it.each<[string, object, object]>([
    ["made an administrator", member, { status: "administrator" }],
    ["muted while there", member, { status: "restricted", is_member: true }],
    ["let speak again", { status: "restricted", is_member: true }, member],
    ["gone", member, gone],
    ["banned after having left", gone, { status: "kicked" }],
  ])("is not someone %s", (_what, was, is) => {
    expect(told(changed(was, is))).toEqual({ is: "nothing" });
  });
});

it("tells that someone blocked the bot, and nothing of their letting it again", () => {
  const change = (status: string, was = "member") => ({ update_id: 42, my_chat_member: { chat: direct, from: { id: 7, is_bot: false, first_name: "Lia" }, date: 1_700_000_000, old_chat_member: { status: was }, new_chat_member: { status } } });
  expect(readUpdate(change("kicked"), { id: 900, username: "caixa_bot", readsAll: false })).toEqual({ is: "news", message: { is: "blocked", id: "b42", at: 1_700_000_000_000, conversation: { id: "900:7", kind: "direct" }, from: { id: "7", name: "Lia" } } });
  expect(readUpdate(change("member", "kicked"), { id: 900, username: "caixa_bot", readsAll: false })).toEqual({ is: "nothing" });
});
