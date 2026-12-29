import { describe, expect, it } from "vitest";

import { newsOf } from "./whatsapp-official-news.ts";

const NUMBER = "106540352242922", ANA = "BR.111", RUI = "BR.222", NOW = Date.UTC(2026, 11, 29, 12), DAY = 24 * 60 * 60_000;
type Fields = Record<string, unknown>;
const at = (ms: number) => String(Math.floor(ms / 1000));
const wrote = (more: Fields = {}): Fields => ({ from: "5511955550101", from_user_id: ANA, id: "wamid.1", timestamp: at(NOW - 1000), type: "text", text: { body: "hi" }, ...more });
const value = (more: Fields, number = NUMBER): Fields => ({ messaging_product: "whatsapp", metadata: { display_phone_number: "551155550100", phone_number_id: number }, ...more });
const change = (more: Fields, number?: string, field = "messages"): Fields => ({ field, value: value(more, number) });
const call = (...changes: unknown[]) => ({ object: "whatsapp_business_account", entry: [{ id: "102290129340398", changes }] });
const read = (...messages: Fields[]) => newsOf(call(change({ messages })), NUMBER, NOW);
const envelope = { id: "wamid.1", at: NOW - 1000, conversation: { id: ANA, kind: "direct" }, from: { id: ANA, phone: "+5511955550101" } };
const plain = { is: "message", ...envelope, forwarded: false, mentioned: false, ownNumber: false };

describe("what someone wrote", () => {
  it("comes with who they are and what they call themselves", () => {
    const got = newsOf(call(change({ contacts: [{ profile: { name: "Rui" }, user_id: RUI }, { profile: { name: "Ana" }, user_id: ANA }], messages: [wrote()] })), NUMBER, NOW);
    expect(got).toEqual({ incoming: [{ ...plain, from: { ...envelope.from, name: "Ana" }, text: "hi" }], settled: [], unread: [] });
  });

  it("enters without a phone, and never without an id: it would be nobody's", () => {
    expect(read(wrote({ from: undefined })).incoming).toMatchObject([{ from: { id: ANA } }]);
    expect(read(wrote({ from: undefined })).incoming[0]!.from).not.toHaveProperty("phone");
    for (const from_user_id of [undefined, "", 7, "a b", "../x"]) expect(read(wrote({ from_user_id })), String(from_user_id)).toEqual({ incoming: [], settled: [], unread: ["text"] });
  });

  it("says what it answers, and when it was passed on", () => {
    expect(read(wrote({ context: { from: "551155550100", id: "wamid.0" } })).incoming).toMatchObject([{ replyTo: "wamid.0", forwarded: false }]);
    for (const mark of ["forwarded", "frequently_forwarded"]) expect(read(wrote({ context: { [mark]: true } })).incoming).toEqual([{ ...plain, text: "hi", forwarded: true }]);
  });

  it("brings files: a film as a document, and a recording as one only when it was made there and not passed on", () => {
    const file = (type: string, more: Fields = {}, rest: Fields = {}) => read(wrote({ type, text: undefined, [type]: { id: "77", mime_type: "a/b", ...more }, ...rest })).incoming[0];
    expect(file("image", { caption: "look" })).toEqual({ ...plain, text: "look", media: [{ ref: "77", kind: "image", mime: "a/b" }] });
    expect(file("document", { filename: "bill.pdf" })).toEqual({ ...plain, media: [{ ref: "77", kind: "document", mime: "a/b", name: "bill.pdf" }] });
    expect(file("video")).toMatchObject({ media: [{ kind: "document" }] });
    expect(file("audio", { voice: true })).toMatchObject({ media: [{ kind: "voice" }] });
    for (const [more, rest] of [[{}, {}], [{ voice: false }, {}], [{ voice: "true" }, {}], [{ voice: true }, { context: { forwarded: true } }], [{ voice: true }, { context: { frequently_forwarded: true } }]] as const) expect(file("audio", more, rest)).toMatchObject({ media: [{ kind: "audio" }] });
    for (const id of [undefined, "", "../7", "7?x=1"]) expect(file("image", { id, caption: "look" })).toEqual({ ...plain, text: "look", unsupported: "other" });
  });

  it("gives back a choice whole, as it was sent", () => {
    const tapped = (interactive: Fields) => read(wrote({ type: "interactive", text: undefined, context: { id: "wamid.0" }, interactive })).incoming[0];
    expect(tapped({ type: "button_reply", button_reply: { id: "0", title: "Yes" } })).toEqual({ ...plain, replyTo: "wamid.0", choice: "Yes" });
    expect(tapped({ type: "list_reply", list_reply: { id: "1", title: "Tomorrow" } })).toMatchObject({ choice: "Tomorrow" });
    expect(tapped({ type: "list_reply", list_reply: { id: "1", title: "Tomorrow in the aftern…", description: "Tomorrow in the afternoon, at the shop" } })).toMatchObject({ choice: "Tomorrow in the afternoon, at the shop" });
    expect(tapped({ type: "product", product: {} })).toEqual({ ...plain, replyTo: "wamid.0", unsupported: "other" });
  });

  it("brings a reaction, and that it was taken back", () => {
    expect(read(wrote({ type: "reaction", text: undefined, reaction: { message_id: "wamid.0", emoji: "👍" } })).incoming).toEqual([{ is: "reaction", ...envelope, of: "wamid.0", reaction: "👍" }]);
    expect(read(wrote({ type: "reaction", text: undefined, reaction: { message_id: "wamid.0" } })).incoming).toMatchObject([{ reaction: null }]);
  });

  it("brings that someone took a message back", () => {
    expect(read(wrote({ type: "revoke", text: undefined, revoke: { original_message_id: "wamid.0" } })).incoming).toEqual([{ is: "delete", ...envelope, of: "wamid.0" }]);
  });

  it("says of the rest only that it is not read", () => {
    for (const [type, unsupported] of [["sticker", "sticker"], ["location", "location"], ["contacts", "contact"], ["order", "other"], ["edit", "other"], ["button", "other"], ["unsupported", "other"], ["of-tomorrow", "other"], [undefined, "other"]] as const) {
      expect(read(wrote({ type, text: undefined, ...(type ? { [type]: { body: "x" } } : {}), errors: [{ code: 131051 }] })).incoming, type).toEqual([{ ...plain, unsupported }]);
    }
    expect(read(wrote({ text: {} })).incoming).toEqual([{ ...plain, unsupported: "other" }]);
  });
});

describe("someone who has another id now", () => {
  const system = (more: Fields) => read(wrote({ type: "system", text: undefined, from_user_id: undefined, system: { body: "Ana changed", ...more } }));
  it("is told in both of its forms, with the phone where there is one", () => {
    const old = { is: "renamed", id: "wamid.1", at: NOW - 1000, conversation: { id: ANA, kind: "direct" }, from: { id: ANA } };
    expect(system({ type: "user_changed_number", wa_id: "5511955550199", user_id: "BR.999", previous_user_id: ANA }).incoming).toEqual([{ ...old, to: { id: "BR.999", phone: "+5511955550199" } }]);
    expect(system({ type: "user_changed_user_id", user_id: "BR.999", previous_user_id: ANA }).incoming).toEqual([{ ...old, to: { id: "BR.999" } }]);
  });

  it("is not told without who they were, nor of the same id or something else the service says", () => {
    for (const more of [{ type: "user_changed_number", user_id: "BR.999" }, { type: "user_changed_user_id", previous_user_id: ANA }, { type: "of-tomorrow", user_id: "BR.999", previous_user_id: ANA }]) expect(system(more), JSON.stringify(more)).toEqual({ incoming: [], settled: [], unread: ["system"] });
    expect(system({ type: "user_changed_number", user_id: ANA, previous_user_id: ANA }).incoming).toEqual([]);
  });
});

describe("what became of a message sent", () => {
  const status = (more: Fields) => newsOf(call(change({ statuses: [{ id: "wamid.9", status: "delivered", timestamp: at(NOW), biz_opaque_callback_data: "out-1", ...more }] })), NUMBER, NOW).settled;
  it("has the id it was sent with, and the code of what went wrong", () => {
    expect(status({ status: "sent" })).toEqual([{ is: "sent", message: "wamid.9", id: "out-1" }]);
    expect(status({})).toEqual([{ is: "delivered", message: "wamid.9", id: "out-1" }]);
    expect(status({ status: "read", biz_opaque_callback_data: undefined }), "read is delivered too").toEqual([{ is: "delivered", message: "wamid.9" }]);
    expect(status({ status: "failed", errors: [{ code: 131026, title: "a secret" }] })).toEqual([{ is: "failed", message: "wamid.9", id: "out-1", code: 131026 }]);
    expect(status({ status: "failed" })).toEqual([{ is: "failed", message: "wamid.9", id: "out-1" }]);
    for (const wrong of [{ status: "of-tomorrow" }, { id: undefined }, { status: "failed", recipient_type: "group" }]) expect(status(wrong)).toEqual([]);
  });
});

describe("a call", () => {
  it("brings only what is of this number, and nothing of a group or of another field", () => {
    const mine = change({ messages: [wrote({ id: "mine" })] }), others = [change({ messages: [wrote({ id: "theirs" })] }, "5"), change({ messages: [wrote({ id: "a-field" })] }, NUMBER, "message_echoes"), change({ messages: [wrote({ id: "a-group", group_id: "g" })] })];
    expect(newsOf(call(others[0], mine, ...others.slice(1)), NUMBER, NOW).incoming.map(({ id }) => id)).toEqual(["mine"]);
  });

  it("puts each conversation in the order it was written", () => {
    const got = read(wrote({ id: "a2", timestamp: at(NOW - 2000) }), wrote({ id: "r1", from_user_id: RUI, timestamp: at(NOW - 9000) }), wrote({ id: "a1", timestamp: at(NOW - 5000) }), wrote({ id: "a3", timestamp: at(NOW - 2000) })).incoming;
    expect(got.filter(({ from }) => from.id === ANA).map(({ id }) => id)).toEqual(["a1", "a2", "a3"]);
    expect(got).toHaveLength(4);
  });

  it("of a thousand with one that makes no sense brings the others", () => {
    const all: unknown[] = Array.from({ length: 1000 }, (_, one) => wrote({ id: `m${one}` }));
    all[500] = { type: { toString: null }, from_user_id: ANA };
    all[501] = null;
    const { incoming, unread } = newsOf(call(change({ messages: all })), NUMBER, NOW);
    expect(incoming).toHaveLength(998);
    expect(unread).toHaveLength(2);
  });

  it("leaves out what is more than eight days old, whatever it is, and takes what is of tomorrow as of now", () => {
    const old = at(NOW - 8 * DAY - 1000), system = { type: "system", system: { type: "user_changed_user_id", user_id: "BR.9", previous_user_id: ANA } };
    expect(newsOf(call(change({ messages: [wrote({ timestamp: old }), wrote({ ...system, timestamp: old })], statuses: [{ id: "w", status: "failed", timestamp: old }] })), NUMBER, NOW)).toEqual({ incoming: [], settled: [], unread: [] });
    expect(read(wrote({ timestamp: at(NOW - 8 * DAY + 1000) })).incoming).toHaveLength(1);
    for (const timestamp of [at(NOW + DAY), undefined, "soon", "-5"]) expect(read(wrote({ timestamp })).incoming[0]!.at, String(timestamp)).toBe(NOW);
  });

  it("is read in any shape, and the log gets no word of it", () => {
    for (const odd of [null, 7, "x", [], {}, { entry: 7 }, { entry: [null, { changes: [null, { field: "messages" }, { field: "messages", value: { metadata: null } }] }] }, call(change({ messages: "x", statuses: 7, contacts: {} }))]) expect(newsOf(odd, NUMBER, NOW)).toEqual({ incoming: [], settled: [], unread: [] });
    expect(read(wrote({ from_user_id: undefined, type: "a secret" })).unread).toEqual(["other"]);
  });
});
