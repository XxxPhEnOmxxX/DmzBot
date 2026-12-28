import { describe, expect, it } from "vitest";

import { readUpdate } from "./telegram-updates.ts";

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
      ...["new_chat_members", "left_chat_member", "new_chat_title", "pinned_message", "migrate_to_chat_id", "migrate_from_chat_id", "forum_topic_created", "video_chat_ended", "message_auto_delete_timer_changed", "group_chat_created", "giveaway_created", "chat_background_set"].map((field) => message({ [field]: {} }, group)),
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
  const moved = (was: object, is: object, chat: object = group) => ({ update_id: 42, my_chat_member: { chat, from: lia, date: AT, old_chat_member: was, new_chat_member: is } });

  it("is told of when it enters, and not when it leaves, is promoted or is blocked", () => {
    expect(news(moved({ status: "left" }, { status: "member" }))).toEqual({ is: "joined", bot: true, id: "j42", at: AT * 1000, conversation: { id: "900:-100123", kind: "group", name: "Plantão" }, from: PLAIN.from });
    for (const is of [{ status: "administrator" }, { status: "restricted", is_member: true }]) expect(news(moved({ status: "kicked" }, is))).toMatchObject({ is: "joined" });
    for (const [was, is, chat] of [[{ status: "member" }, { status: "left" }], [{ status: "member" }, { status: "administrator" }], [{ status: "left" }, { status: "restricted", is_member: false }], [{ status: "kicked" }, { status: "member" }, direct], [{ status: "left" }, { status: "administrator" }, { id: -5, type: "channel" }]] as const) {
      expect(read(moved(was, is, chat)), JSON.stringify([was, is])).toEqual({ is: "nothing" });
    }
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
      { update_id: 9, callback_query: { id: "q", from: lia, data: "0", message: { message_id: 5, date: AT, chat: direct, text: "?", reply_markup: { inline_keyboard: [[{ text: "Sim", callback_data: "0" }]] } } } },
    ];
    let seed = 7;
    const draw = (below: number) => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % below;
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
