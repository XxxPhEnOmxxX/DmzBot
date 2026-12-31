import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ConnectionState, Outgoing } from "../driver.ts";
import { createFakeWhatsAppOfficial, type FakeWhatsAppOfficial } from "../testing/fake-whatsapp-official.ts";
import { createWhatsAppOfficialApi } from "./whatsapp-official-api.ts";
import { createSending, SEND_TIMES, type Sending } from "./whatsapp-official-send.ts";
import { templateOf } from "./whatsapp-official-templates.ts";

const body = (text: string) => ({ type: "BODY", text });
const raw = (more: object = {}) => ({ name: "visit", language: "pt_BR", category: "UTILITY", status: "APPROVED", parameter_format: "NAMED", components: [body("Olá, {{who}}. Vamos {{day}}, {{who}}.")], ...more });
const usable = (more: object) => templateOf(raw(more))?.usable;

describe("a template of the service", () => {
  it("is read with the whole of its text, as it arrives, and each field once in the order it comes", () => {
    expect(templateOf(raw())).toMatchObject({ name: "visit", language: "pt_BR", category: "utility", text: "Olá, {{who}}. Vamos {{day}}, {{who}}.", fields: ["who", "day"], usable: true, state: "APPROVED" });
    expect(templateOf(raw({ components: [{ type: "HEADER", format: "TEXT", text: "Visita" }, body("Vamos hoje."), { type: "FOOTER", text: "Responda PARAR" }] }))).toMatchObject({ text: "Visita\n\nVamos hoje.\n\nResponda PARAR", fields: [], usable: true });
    expect(templateOf(raw({ parameter_format: "POSITIONAL", components: [body("{{2}} e {{1}}")] }))).toMatchObject({ fields: ["1", "2"], usable: true });
    expect(templateOf(raw({ parameter_format: undefined, components: [body("{{1}}")] })), "by position unless it is said").toMatchObject({ fields: ["1"], usable: true });
  });

  it("with what is not sent here says so: buttons, media, a field in the title, a code to sign in, what is not known", () => {
    for (const component of [{ type: "BUTTONS", buttons: [{ type: "URL" }] }, { type: "HEADER", format: "IMAGE" }, { type: "HEADER", format: "TEXT", text: "Oi, {{1}}" }, { type: "CAROUSEL" }, { type: "limited_time_offer" }, null]) {
      expect(usable({ components: [component, body("a")] }), JSON.stringify(component)).toBe("unsupported");
    }
    for (const more of [{ category: "AUTHENTICATION" }, { components: [] }, { components: "x" }, { components: [body("a {{b c}}")] }, { parameter_format: "POSITIONAL", components: [body("{{1}} {{3}}")] }, { parameter_format: "POSITIONAL", components: [body("{{who}}")] }, { parameter_format: "NEW" }]) expect(usable(more), JSON.stringify(more)).toBe("unsupported");
  });

  it("that the service holds back says how it is, and one with no name is none", () => {
    for (const status of ["PENDING", "REJECTED", "PAUSED", "DISABLED", "ARCHIVED"]) expect(templateOf(raw({ status }))).toMatchObject({ usable: "state", state: status });
    expect(usable({ status: undefined })).toBe("state");
    for (const one of [null, "x", raw({ name: 1 }), raw({ language: "" })]) expect(templateOf(one)).toBeNull();
  });
});

describe("sent", () => {
  const TOKEN = `EAA${randomBytes(20).toString("hex")}`, ANA = "BR.111";
  let fake: FakeWhatsAppOfficial, stop: AbortController, said: ConnectionState[], sending: Sending, ids: number;
  beforeEach(() => {
    [stop, said, ids] = [new AbortController(), [], 0];
    fake = createFakeWhatsAppOfficial({ token: TOKEN, appSecret: "a-key", page: 2 });
    fake.account("1");
    fake.number("2", { account: "1" });
    const api = createWhatsAppOfficialApi({ token: TOKEN, fetch: fake.fetch, signal: stop.signal });
    sending = createSending({ api, sends: api, phoneNumberId: "2", accountId: "1", stop: stop.signal, times: { ...SEND_TIMES, channelMs: 0, deliveredMs: 0, noticeMs: 10 }, account: (state) => { said.push(state); }, notDelivered: () => {}, toPhone: () => {} });
  });
  afterEach(() => { stop.abort(); fake.check(); });
  const write = (values: Record<string, string> = { who: "Lia", day: "segunda" }, name = "visit", more: Partial<Outgoing> = {}) => sending.send({ conversation: ANA, id: `m${ids += 1}`, reply: false, template: { name, language: "pt_BR", values }, ...more });
  const lists = () => fake.calls.filter(({ path }) => path === "1/message_templates").length;

  it("lists them all, page after page, and rejects by a code when it could not", async () => {
    for (let at = 0; at < 5; at += 1) fake.template(raw({ name: `t${at}` }));
    expect((await sending.templates()).map(({ name }) => name)).toEqual(["t0", "t1", "t2", "t3", "t4"]);
    expect(lists()).toBe(3);
    fake.refuses("GET 1/message_templates", { code: 190 });
    await expect(sending.templates()).rejects.toThrow("templates: 190");
    expect(said).toEqual([{ is: "refused", why: "credentials" }]);
  });

  it("has its fields by name where they have one, and in their order where they do not", async () => {
    fake.template(raw());
    fake.template(raw({ name: "order", parameter_format: "POSITIONAL", components: [body("{{2}} para {{1}}")] }));
    fake.template(raw({ name: "plain", components: [body("Oi.")] }));
    expect(await write()).toMatchObject({ is: "sent" });
    expect(fake.taken.at(-1)).toMatchObject({ text: "Olá, Lia. Vamos segunda, Lia.", body: { type: "template", recipient: ANA, template: { name: "visit", language: { code: "pt_BR" }, components: [{ type: "body", parameters: [{ type: "text", parameter_name: "who", text: "Lia" }, { type: "text", parameter_name: "day", text: "segunda" }] }] } } });
    expect(fake.taken.at(-1)!.body).not.toHaveProperty("text");
    await write({ 2: "Entrega", 1: "Lia" }, "order");
    expect(fake.taken.at(-1)!.body.template.components[0].parameters).toEqual([{ type: "text", text: "Lia" }, { type: "text", text: "Entrega" }]);
    await write({}, "plain");
    expect(fake.taken.at(-1)!.body.template).toEqual({ name: "plain", language: { code: "pt_BR" } });
    expect(lists(), "the list is asked for once").toBe(2);
  });

  it("does not leave when the service has no such one, holds it back, or a field is missing; and it looks again before it says so", async () => {
    fake.template(raw({ status: "PAUSED" }));
    expect(await write()).toEqual({ is: "refused", why: "template" });
    expect(await write(undefined, "another")).toEqual({ is: "refused", why: "template" });
    fake.template(raw({ name: "buttons", components: [body("Oi, {{who}} e {{day}}."), { type: "BUTTONS", buttons: [] }] }));
    expect(await write(undefined, "buttons"), "the service would take it, and it is not sent here").toEqual({ is: "refused", why: "template" });
    expect(fake.calls.some(({ path }) => path === "2/messages")).toBe(false);
    fake.template(raw());
    expect(await write(), "it is in use again").toMatchObject({ is: "sent" });
    for (const values of [{ who: "Lia" }, { who: "Lia", day: " " }] as Record<string, string>[]) expect(await write(values)).toEqual({ is: "refused", why: "template" });
    expect(await write(undefined, undefined, { choices: ["Yes"] })).toEqual({ is: "refused", why: "unsupported" });
    expect(fake.taken).toHaveLength(1);
  });

  it("refused by the service has the list read again, for it changed there", async () => {
    fake.template(raw());
    await write();
    const had = lists();
    fake.answerNext({ code: 132015 });
    expect(await write()).toEqual({ is: "refused", why: "template" });
    await write();
    expect(lists()).toBe(had + 1);
  });

  it("goes later when the list could not be had: nothing left", async () => {
    fake.template(raw());
    fake.fail("cut");
    expect(await write()).toMatchObject({ is: "later" });
    fake.refuses("GET 1/message_templates", { code: 190 });
    expect(await write()).toMatchObject({ is: "later" });
    expect(said).toEqual([{ is: "refused", why: "credentials" }]);
    expect(fake.taken).toEqual([]);
  });
});

describe("what comes from the service is cut here, not left to a screen", () => {
  it("lists nothing under a name or a language that is not one short line, for the name is what it is asked for by", () => {
    for (const name of ["a".repeat(513), "two\nlines", "turned\u202Earound", "a\u2028b"]) expect(templateOf(raw({ name }))).toBeNull();
    expect(templateOf(raw({ language: "x".repeat(33) }))).toBeNull();
    expect(templateOf(raw({ name: "a".repeat(512) }))).not.toBeNull();
  });

  it("cuts a text longer than any the service takes, which then may not be turned on, and the category and state", () => {
    const long = templateOf(raw({ components: [body("y".repeat(5000))] }))!;
    expect([long.text.length, long.usable]).toEqual([4096, "unsupported"]);
    const worded = templateOf(raw({ category: "c".repeat(200), status: "s".repeat(200) }))!;
    expect([worded.category.length, worded.state.length]).toEqual([64, 64]);
  });
});
