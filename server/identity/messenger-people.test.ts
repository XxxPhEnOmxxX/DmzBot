import type { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MessengerRef, Sender } from "../messengers/driver.ts";
import { createSeal } from "../messengers/seal.ts";
import { readAudit } from "./audit.ts";
import { studioChanged } from "../studio/live.ts";
import { createEmailChange } from "./email-change.ts";
import { emailProven, proveEmail } from "./email-proofs.ts";
import { issueLink } from "./links.ts";
import { createMessengerPeople } from "./messenger-people.ts";
import { createMessengers, MessengerError } from "./messengers.ts";
import { createOnboarding } from "./onboarding.ts";
import { createOrg } from "./org.ts";
import { changePerson } from "./people.ts";
import { createSignIn } from "./sign-in.ts";
import { hashPassword } from "./password.ts";
import { activePerson, arrivalsOf, identityContext, mailedToken, manualClock, recordingMail, temporaryIdentity } from "./test-fixtures.ts";

vi.mock("../studio/live.ts", () => ({ studioChanged: vi.fn() }));

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const LIA: Sender = { id: "tg-900111222333", name: "Lia Souza", phone: "+5511987654321" };
const EVE: Sender = { id: "tg-666", name: "Eve" };
const CLIENT = { origin: "203.0.113.9" };

function fixture({ proven = true } = {}) {
  const { db, close } = temporaryIdentity();
  const dir = mkdtempSync(join(tmpdir(), "dmz-people-"));
  ends.push(close, () => rmSync(dir, { recursive: true, force: true }));
  const clock = manualClock(), mail = recordingMail(), seal = createSeal(dir);
  const [owner, admin, lia, bo] = [["owner@acme.test", "owner"], ["admin@acme.test", "admin"], ["lia@acme.test", "member"], ["bo@acme.test", "member"]].map(([email, profile]) => activePerson(db, email!, profile!).id) as [string, string, string, string];
  if (proven) for (const id of [owner, admin, lia, bo]) proveEmail(db, id, "sign-in", clock.now());
  const bots: Record<string, { name: string; owner: string | null; own: boolean }> = { orders: { name: "Orders", owner: null, own: false }, "of-lia": { name: "Lia's", owner: lia, own: true } };
  const messengers = createMessengers(db, createOrg(db).read, clock.now);
  messengers.judgeWith({ bot: (id) => bots[id] ?? null, ownBotOf: (person) => person === lia ? "of-lia" : null, gaps: () => ({}) });
  const reach = new Set([owner, admin, lia, bo]), told: unknown[] = [], gave: unknown[] = [], left: [string, string][] = [];
  const space = (channel: MessengerRef) => channel.settings.space ?? "one";
  let address: string | null = "https://chat.test/";
  /** When each channel changed of account, and who said they are still they. */
  const moved = new Map<string, number>(), confirmed = new Set<string>(), wrote = new Set<string>(), wished = new Map<string, string[]>();
  const people = createMessengerPeople(identityContext(db, mail, clock.now), {
    messengers, ...seal,
    service: (channel) => ({ space: space(channel), link: (code) => address && `${address}${channel.id}?start=${code}` }),
    uses: (person, bot) => reach.has(person) || bots[bot]?.owner === person,
    tell: (person, news) => { told.push([person, news]); }, ask: (person, news) => { told.push(["asked", person, news]); },
    unlinked: (person, channel) => { left.push([person, channel]); },
    untell: (person, news) => { told.push(["undone", person, news]); },
    give: (channel, ref, bot) => { gave.push([channel, ref, bot]); },
    accounts: { waits: (channel, ref, since) => since <= (moved.get(channel) ?? 0) && !confirmed.has(`${channel} ${ref}`), confirm: (channel, ref) => { confirmed.add(`${channel} ${ref}`); } },
    contactsAmong: (channel, refs) => new Set(refs.filter((ref) => wrote.has(`${channel} ${ref}`))),
  }, (person) => wished.get(person) ?? []);
  const channel = (name = "Sales", settings: Record<string, string> = {}, kind = "simulated") => {
    const made = messengers.add(admin, { kind, name, place: { at: "company" }, settings, default: { bot: "orders" } });
    return messengers.change(admin, made.id, 1, { on: true });
  };
  const refOf = (sender: Sender, where = "one") => seal.refOf(where, sender.id);
  const audited = () => readAudit(db, { limit: 100 }).events.filter(({ event }) => event.startsWith("agents.messenger-person") || event.startsWith("agents.messenger-invite")).reverse();
  /** Lia's phone, linked by a code. */
  const linked = async (at: string, who = lia, sender = LIA) => {
    const { id, code } = people.startCode(who, at);
    people.offerCode(at, sender, code);
    return people.confirmCode(who, id);
  };
  return { left, wrote, wished, db, clock, mail, seal, owner, admin, lia, bo, bots, messengers, people, channel, refOf, audited, linked, reach, told, gave, moves: (id: string) => { clock.advance(1); moved.set(id, clock.now()); confirmed.clear(); clock.advance(1); }, noAddress: () => { address = null; } };
}
const refusal = async (work: () => unknown): Promise<string> => {
  try { await work(); } catch (error) { if (error instanceof MessengerError) return error.code; throw error; }
  return "done";
};
const dump = (db: DatabaseSync) => JSON.stringify(["messenger_people", "messenger_codes", "throttles", "audit"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()), (_key, value: unknown) => value instanceof Uint8Array ? Buffer.from(value).toString("latin1") : value);
const tokenOf = (mail: { sent: { text: string }[] }) => /start=([\w-]+)/.exec(mail.sent.at(-1)!.text)![1]!;
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

describe("a code asked for on the web", () => {
  it("has six digits, ten minutes and a link that brings it, and links nobody before the yes on the web", async () => {
    const { people, channel, clock, lia, refOf } = fixture(), at = channel().id, asked = people.startCode(lia, at);
    expect(asked).toEqual({ id: expect.any(String), code: expect.stringMatching(/^\d{6}$/), link: `https://chat.test/${at}?start=${asked.code}`, until: clock.now() + 10 * MINUTE });
    expect(people.offerCode(at, LIA, ` ${asked.code} `)).toBe("offered");
    expect(people.personOf("one", refOf(LIA))).toBeNull();
    expect(people.of(lia)).toMatchObject({ linked: [], codes: [{ id: asked.id, channel: at, until: asked.until, from: { name: "Lia Souza", phoneEnd: "4321" } }] });
    expect(await people.confirmCode(lia, asked.id)).toEqual({ is: "linked", id: expect.any(String) });
    expect(people.personOf("one", refOf(LIA))).toBe(lia);
    expect(people.of(lia)).toMatchObject({ linked: [{ name: "Lia Souza", how: "code", channels: ["Sales"] }], codes: [], channels: [{ id: at, name: "Sales", kind: "simulated", linked: true }] });
  });

  it("is confirmed only once someone sent it, by whoever asked for it, and never over who was shown", async () => {
    const { people, channel, lia, bo, refOf } = fixture(), at = channel().id, { id, code } = people.startCode(lia, at);
    expect(await refusal(() => people.confirmCode(lia, id))).toBe("code");
    people.offerCode(at, LIA, code);
    expect(people.offerCode(at, EVE, code)).toBe("none");
    expect(people.offerCode(at, LIA, code)).toBe("offered");
    expect(await refusal(() => people.confirmCode(bo, id))).toBe("code");
    await people.confirmCode(lia, id);
    expect([people.personOf("one", refOf(LIA)), people.personOf("one", refOf(EVE))]).toEqual([lia, null]);
  });

  it("does not serve expired, used, replaced or on another channel", async () => {
    const { people, channel, clock, linked, lia, bo } = fixture(), [one, two] = [channel("One").id, channel("Two").id], first = people.startCode(lia, one);
    people.startCode(lia, two);
    expect(people.offerCode(two, LIA, first.code)).toBe("none");
    const second = people.startCode(lia, one);
    if (first.code !== second.code) expect(people.offerCode(one, LIA, first.code)).toBe("none");
    people.offerCode(one, LIA, second.code);
    await people.confirmCode(lia, second.id);
    expect(people.offerCode(one, LIA, second.code)).toBe("none");
    expect(await people.confirmCode(lia, second.id), "the same yes again").toEqual({ is: "linked", id: people.of(lia).linked[0]!.id });
    people.unbind(lia, people.of(lia).linked[0]!.id);
    expect(await refusal(() => people.confirmCode(lia, second.id)), "and it brings back no link undone").toBe("code");
    await linked(one, bo);
    expect(await refusal(() => people.confirmCode(lia, second.id)), "nor says anything of whose it is now").toBe("code");
    const third = people.startCode(lia, one);
    people.offerCode(one, LIA, third.code);
    clock.advance(10 * MINUTE);
    expect(people.offerCode(one, LIA, third.code)).toBe("none");
    expect(await refusal(() => people.confirmCode(lia, third.id))).toBe("code");
    expect(people.of(lia).codes).toEqual([]);
  });

  it("refuses the sixth try of a sender, and the thirty-first of a channel, for ten minutes", () => {
    const { people, channel, clock, lia, bo } = fixture(), at = channel().id, { code } = people.startCode(lia, at), wrong = other(code);
    for (let n = 0; n < 5; n++) expect(people.offerCode(at, EVE, wrong)).toBe("none");
    expect(people.offerCode(at, EVE, code)).toBe("limit");
    for (let n = 0; n < 25; n++) expect(people.offerCode(at, { id: `s${n % 6}` }, wrong), String(n)).toBe("none");
    expect(people.offerCode(at, LIA, code)).toBe("limit");
    clock.advance(10 * MINUTE);
    const fresh = people.startCode(bo, at);
    expect(people.offerCode(at, EVE, fresh.code)).toBe("offered");
  });

  it("counts no try while no code is open there, nor over a text that is not a code", () => {
    const { people, channel, lia } = fixture(), at = channel().id;
    for (let n = 0; n < 40; n++) expect(people.offerCode(at, EVE, "123456")).toBe("none");
    const { code } = people.startCode(lia, at);
    for (let n = 0; n < 40; n++) expect(people.offerCode(at, EVE, `the order ${code} is late`)).toBe("none");
    expect(people.offerCode(at, EVE, `${code.slice(0, 3)} ${code.slice(3)}`)).toBe("offered");
  });

  it("is asked for only on a channel that is on, has an address and serves the person", async () => {
    const { people, channel, messengers, db, admin, lia, reach, noAddress } = fixture(), at = channel();
    reach.delete(lia);
    expect(people.of(lia).channels).toEqual([]);
    expect(await refusal(() => people.startCode(lia, at.id))).toBe("missing");
    const own = messengers.link(admin, at.id, 2, { own: true });
    expect(people.of(lia).channels).toHaveLength(1);
    messengers.unlink(admin, at.id, 3, own.id);
    reach.add(lia);
    messengers.change(admin, at.id, 4, { on: false });
    expect(await refusal(() => people.startCode(lia, at.id))).toBe("off");
    messengers.change(admin, at.id, 5, { on: true });
    noAddress();
    expect(people.startCode(lia, at.id).link).toBeNull();
    const before = JSON.stringify(readAudit(db, { limit: 100 }));
    expect(await refusal(() => people.invite(admin, lia, at.id))).toBe("off");
    expect(JSON.stringify(readAudit(db, { limit: 100 }))).toBe(before);
    expect(await refusal(() => people.startCode(lia, "nowhere"))).toBe("missing");
  });
});

describe("one identity", () => {
  it("is one person's: another is refused, and not told whose it is", async () => {
    const { people, channel, linked, lia, bo, refOf } = fixture(), at = channel().id;
    await linked(at);
    const { id, code } = people.startCode(bo, at);
    people.offerCode(at, LIA, code);
    const error = await people.confirmCode(bo, id).then(() => null, (thrown: Error) => thrown);
    expect(error).toMatchObject({ code: "taken", status: 409 });
    expect(error!.message).not.toMatch(/lia|acme/i);
    expect(people.personOf("one", refOf(LIA))).toBe(lia);
  });

  it("is the same person on every channel of its space, and nobody's in another", async () => {
    const { people, channel, linked, lia, refOf } = fixture(), at = channel("One").id;
    channel("Two");
    channel("Far", { space: "far" });
    await linked(at);
    expect(people.personOf("far", refOf(LIA, "far"))).toBeNull();
    expect(people.of(lia).channels.map(({ name, linked }) => [name, linked])).toEqual([["One", true], ["Two", true], ["Far", false]]);
    expect(people.of(lia).linked).toMatchObject([{ channels: ["One", "Two"] }]);
  });

  // U3 of 2026-12-27-90: a space per channel does not make the same account of a kind two people's.
  it("is refused to another person on another channel of the same kind, by a code, an invitation or by hand", async () => {
    const { people, channel, linked, admin, lia, bo, mail, refOf } = fixture(), near = channel("One").id, far = channel("Far", { space: "far" }).id;
    await linked(near);
    const { id, code } = people.startCode(bo, far);
    people.offerCode(far, LIA, code);
    expect(await refusal(() => people.confirmCode(bo, id))).toBe("taken");
    expect(await refusal(() => people.bindByHand(admin, far, LIA, bo))).toBe("taken");
    await people.invite(admin, bo, far);
    expect(people.acceptInvite(far, LIA, tokenOf(mail))).toEqual({ is: "invited" });
    const open = people.of(bo).codes.find(({ how }) => how === "invite")!;
    expect(await refusal(() => people.confirmCode(bo, open.id))).toBe("taken");
    expect(people.personOf("far", refOf(LIA, "far"))).toBeNull();
    await linked(far);
    expect([people.personOf("one", refOf(LIA)), people.personOf("far", refOf(LIA, "far"))]).toEqual([lia, lia]);
  });

  it("is another account where the kind of channel is another, though the number is the same", async () => {
    const { people, channel, linked, lia, bo, refOf } = fixture(), near = channel("One").id, other = channel("Other", { space: "other" }, "another").id;
    await linked(near);
    await linked(other, bo);
    expect([people.personOf("one", refOf(LIA)), people.personOf("other", refOf(LIA, "other"))]).toEqual([lia, bo]);
  });

  it("may be linked to another once the first one's link is undone", async () => {
    const { people, channel, linked, lia, bo, refOf } = fixture(), near = channel("One").id, far = channel("Far", { space: "far" }).id;
    await linked(near);
    people.unbind(lia, people.of(lia).linked[0]!.id);
    await linked(far, bo);
    expect(people.personOf("far", refOf(LIA, "far"))).toBe(bo);
  });

  // A link kept before the column has nothing to compare by until its account is confirmed again.
  it("holds a link made before this to its kind from the next time its person confirms it", async () => {
    const { db, people, channel, linked, bo } = fixture(), near = channel("One").id, far = channel("Far", { space: "far" }).id;
    await linked(near);
    db.exec("UPDATE messenger_people SET kind_ref = NULL");
    await linked(near);
    const { id, code } = people.startCode(bo, far);
    people.offerCode(far, LIA, code);
    expect(await refusal(() => people.confirmCode(bo, id))).toBe("taken");
  });

  it("is found by its person on each channel it speaks for them on, and no longer once it does not", async () => {
    const f = fixture(), at = f.channel().id, elsewhere = f.channel("Other", { space: "two" }).id;
    await f.linked(at);
    expect([f.people.speakingFor(at, f.lia), f.people.speakingFor(elsewhere, f.lia), f.people.speakingFor(at, f.bo), f.people.speakingFor("gone", f.lia)]).toEqual([[f.refOf(LIA)], [], [], []]);
    f.db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(f.lia);
    expect(f.people.speakingFor(at, f.lia)).toEqual([]);
  });

  it("is nobody's while its person is disabled", async () => {
    const { people, channel, linked, db, lia, refOf } = fixture();
    await linked(channel().id);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(lia);
    expect(people.personOf("one", refOf(LIA))).toBeNull();
  });

  it("is undone by its person or by who manages the channels, at once", async () => {
    const { people, channel, linked, lia, bo, admin, refOf } = fixture(), at = channel().id, first = await linked(at);
    if (first.is !== "linked") throw new Error(first.is);
    expect(await refusal(() => people.unbind(bo, first.id))).toBe("missing");
    people.unbind(lia, first.id);
    expect(people.personOf("one", refOf(LIA))).toBeNull();
    const again = await linked(at);
    people.unbind(admin, again.is === "linked" ? again.id : "");
    expect(people.personOf("one", refOf(LIA))).toBeNull();
    expect(await refusal(() => people.unbind(admin, "nothing"))).toBe("missing");
  });
});

describe("a proven e-mail", () => {
  it("is asked for before a link, by a code sent then", async () => {
    const { people, channel, mail, lia, refOf, db } = fixture({ proven: false }), at = channel().id, { id, code } = people.startCode(lia, at);
    people.offerCode(at, LIA, code);
    expect(await people.confirmCode(lia, id)).toMatchObject({ is: "email" });
    expect(await people.confirmCode(lia, id)).toMatchObject({ is: "email" });
    expect(mail.sent.map(({ kind, to }) => [kind, to])).toEqual([["messenger-code", "lia@acme.test"]]);
    const sent = /\b(\d{6})\b/.exec(mail.sent[0]!.text)![1]!;
    expect(await refusal(() => people.confirmCode(lia, id, other(sent)))).toBe("wrong");
    expect(people.personOf("one", refOf(LIA))).toBeNull();
    expect(await people.confirmCode(lia, id, sent)).toMatchObject({ is: "linked" });
    expect(emailProven(db, lia)).toBe(true);
  });

  it("gives five tries to the code, which a new one does not give back", async () => {
    const { people, channel, mail, clock, lia } = fixture({ proven: false }), at = channel().id, { id, code } = people.startCode(lia, at);
    people.offerCode(at, LIA, code);
    await people.confirmCode(lia, id);
    const codeOf = () => /\b(\d{6})\b/.exec(mail.sent.at(-1)!.text)![1]!;
    for (let n = 0; n < 3; n++) expect(await refusal(() => people.confirmCode(lia, id, other(codeOf())))).toBe("wrong");
    clock.advance(MINUTE);
    await people.confirmCode(lia, id);
    expect(mail.sent).toHaveLength(2);
    for (let n = 0; n < 2; n++) expect(await refusal(() => people.confirmCode(lia, id, other(codeOf())))).toBe("wrong");
    expect(await refusal(() => people.confirmCode(lia, id, codeOf()))).toBe("limit");
    clock.advance(MINUTE);
    expect(await refusal(() => people.confirmCode(lia, id))).toBe("limit");
  });

  it("says so when the code could not be sent, and sends another at once", async () => {
    const { people, channel, mail, lia } = fixture({ proven: false }), at = channel().id, { id, code } = people.startCode(lia, at);
    people.offerCode(at, LIA, code);
    vi.spyOn(mail, "sendAwaited").mockResolvedValueOnce(false);
    expect(await refusal(() => people.confirmCode(lia, id))).toBe("mail");
    expect(await people.confirmCode(lia, id)).toMatchObject({ is: "email" });
    expect(mail.sent).toHaveLength(1);
  });

  it("comes with a sign-in by code and a new address confirmed from it, and goes with a change of address", async () => {
    const { db, mail, clock, admin } = fixture({ proven: false }), context = identityContext(db, mail, clock.now), signIn = createSignIn(context);
    db.prepare("UPDATE passwords SET hash = ? WHERE person_id = ?").run(await hashPassword("a long enough passphrase 1"), admin);
    const asked = await signIn.signIn({ email: "admin@acme.test", password: "a long enough passphrase 1" }, CLIENT);
    if (asked.status !== "code") throw new Error(asked.status);
    expect(emailProven(db, admin)).toBe(false);
    signIn.code({ challengeId: asked.challengeId, code: /\b(\d{6})\b/.exec(mail.sent.at(-1)!.text)![1]! }, { ...CLIENT, deviceToken: asked.deviceToken });
    expect(emailProven(db, admin)).toBe(true);
    db.prepare("UPDATE people SET email = 'new@acme.test' WHERE id = ?").run(admin);
    expect(emailProven(db, admin)).toBe(false);
  });

  it("does not come with an account's invitation that the administrator had to hand over", async () => {
    const { db, mail, clock, admin } = fixture({ proven: false }), onboarding = createOnboarding(identityContext(db, mail, clock.now), {}, arrivalsOf(db));
    const accept = async (token: string) => {
      const entered = await onboarding.acceptInvite({ token, name: "New", password: "a long enough passphrase 1" }, CLIENT);
      if (entered.status !== "done") throw new Error(entered.status);
      return entered.session;
    };
    const mailed = await onboarding.invite(admin, { email: "mailed@acme.test", profileId: "member" }, CLIENT);
    await accept(mailedToken(mail, "convite"));
    vi.spyOn(mail, "sendAwaited").mockResolvedValueOnce(false);
    const handed = await onboarding.invite(admin, { email: "handed@acme.test", profileId: "member" }, CLIENT);
    if (mailed.status !== "done" || handed.status !== "done") throw new Error("not invited");
    await accept(handed.link!.split("#")[1]!);
    expect([emailProven(db, mailed.id), emailProven(db, handed.id)]).toEqual([true, false]);
  });
});

describe("an invitation", () => {

  /** The one the person is asked about. */
  const asked = (people: ReturnType<typeof fixture>["people"], who: string) => people.of(who).codes[0]!;

  it("goes only by e-mail, with 128 bits and 72 hours, and links whoever opened it only once its person says yes on the web", async () => {
    const { people, channel, mail, clock, admin, lia, refOf, db, told, gave } = fixture({ proven: false }), at = channel().id;
    const made = await people.invite(admin, lia, at, "orders");
    expect(made).toEqual({ until: clock.now() + 72 * HOUR });
    expect(mail.sent.map(({ kind, to }) => [kind, to])).toEqual([["messenger-invite", "lia@acme.test"]]);
    expect(people.of(lia).codes, "nobody opened it, so there is nothing to say yes to").toEqual([]);
    const token = tokenOf(mail);
    expect(Buffer.from(token, "base64url")).toHaveLength(16);
    expect(people.waitsForYes(at, LIA)).toBe(false);
    expect(people.acceptInvite(at, LIA, token)).toEqual({ is: "invited" });
    expect(people.acceptInvite(at, LIA, token), "the same message, delivered again").toEqual({ is: "invited" });
    expect([people.personOf("one", refOf(LIA)), emailProven(db, lia), gave, told]).toEqual([null, false, [], [["asked", lia, { channel: "Sales", how: "invite" }]]]);
    expect([people.waitsForYes(at, LIA), people.waitsForYes(at, EVE)]).toEqual([true, false]);
    expect(asked(people, lia)).toEqual({ id: expect.any(String), channel: at, kind: "simulated", name: "Sales", at: clock.now(), until: clock.now() + 24 * HOUR, how: "invite", by: "admin@acme.test", from: { name: "Lia Souza", phoneEnd: "4321" } });
    const { id } = asked(people, lia), yes = await people.confirmCode(lia, id);
    expect(yes).toEqual({ is: "linked", id: expect.any(String) });
    expect(await people.confirmCode(lia, id), "said again in another tab").toEqual(yes);
    expect(told).toHaveLength(2);
    expect([people.personOf("one", refOf(LIA)), emailProven(db, lia), people.waitsForYes(at, LIA)]).toEqual([lia, true, false]);
    expect(people.of(lia)).toMatchObject({ linked: [{ how: "invite" }], codes: [] });
    expect(gave).toEqual([[at, refOf(LIA), "orders"]]);
    expect(people.acceptInvite(at, LIA, token)).toEqual({ is: "linked", person: lia, bot: "orders", ref: refOf(LIA) });
    expect(people.acceptInvite(at, EVE, token)).toBeNull();
  });

  it("opened by a second account never takes the place of the first, which is who its person sees", async () => {
    const { people, channel, mail, admin, lia, refOf, told } = fixture(), at = channel().id;
    await people.invite(admin, lia, at);
    const token = tokenOf(mail);
    people.acceptInvite(at, EVE, token);
    expect(people.acceptInvite(at, LIA, token)).toEqual({ is: "taken" });
    expect(asked(people, lia).from).toEqual({ name: "Eve", phoneEnd: null });
    expect(told).toHaveLength(1);
    await people.confirmCode(lia, asked(people, lia).id);
    expect([people.personOf("one", refOf(EVE)), people.personOf("one", refOf(LIA))]).toEqual([lia, null]);
  });

  it("said no to is over for everyone, and only its person says it", async () => {
    const { people, channel, mail, admin, lia, bo, audited } = fixture(), at = channel().id;
    await people.invite(admin, lia, at);
    const token = tokenOf(mail);
    people.acceptInvite(at, EVE, token);
    const { id } = asked(people, lia);
    expect(await refusal(() => people.refuseCode(bo, id))).toBe("code");
    expect(await refusal(() => people.confirmCode(bo, id))).toBe("code");
    people.refuseCode(lia, id);
    expect([people.of(lia).codes, people.waitsForYes(at, EVE)]).toEqual([[], false]);
    expect(await refusal(() => people.confirmCode(lia, id))).toBe("code");
    expect([people.acceptInvite(at, EVE, token), people.acceptInvite(at, LIA, token)]).toEqual([null, null]);
    expect(audited().at(-1)).toMatchObject({ event: "agents.messenger-invite-refused", actor: lia, target: lia, details: { channel: "Sales" } });
    const { id: code } = people.startCode(lia, at);
    people.refuseCode(lia, code);
    expect(people.of(lia).codes).toEqual([]);
    expect(audited().filter(({ event }) => event.endsWith("refused"))).toHaveLength(1);
  });

  it("waits a day for the yes, and is over with the right of who sent it", async () => {
    const { people, channel, mail, clock, db, admin, owner, lia } = fixture(), at = channel().id;
    await people.invite(admin, lia, at);
    clock.advance(71 * HOUR);
    people.acceptInvite(at, LIA, tokenOf(mail));
    const late = asked(people, lia).id;
    clock.advance(24 * HOUR - 1);
    expect(people.waitsForYes(at, LIA)).toBe(true);
    clock.advance(1);
    expect([people.waitsForYes(at, LIA), people.of(lia).codes]).toEqual([false, []]);
    expect(await refusal(() => people.confirmCode(lia, late))).toBe("code");
    await people.invite(admin, lia, at);
    people.acceptInvite(at, LIA, tokenOf(mail));
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(admin);
    expect(await refusal(() => people.confirmCode(lia, asked(people, lia).id))).toBe("code");
    await people.invite(owner, lia, at);
    expect(people.waitsForYes(at, LIA), "another invitation replaces it").toBe(false);
  });

  it("once used, is not used again by another account of the same person, and one linked already needs no other yes", async () => {
    const { people, channel, linked, mail, admin, lia, gave, refOf } = fixture(), at = channel().id;
    await linked(at, lia, EVE);
    await people.invite(admin, lia, at, "orders");
    const token = tokenOf(mail);
    expect(people.acceptInvite(at, EVE, token)).toEqual({ is: "linked", person: lia, bot: "orders", ref: refOf(EVE) });
    expect(people.acceptInvite(at, LIA, token)).toBeNull();
    expect(gave).toEqual([[at, refOf(EVE), "orders"]]);
  });

  it("does not serve late, on another channel, replaced, or once who sent it may no longer", async () => {
    const { people, channel, mail, clock, db, admin, owner, lia } = fixture(), [one, two] = [channel("One").id, channel("Two").id];
    await people.invite(admin, lia, one);
    const first = tokenOf(mail);
    expect(people.acceptInvite(two, LIA, first)).toBeNull();
    await people.invite(admin, lia, one);
    expect(people.acceptInvite(one, LIA, first)).toBeNull();
    const second = tokenOf(mail);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(admin);
    expect(people.acceptInvite(one, LIA, second)).toBeNull();
    await people.invite(owner, lia, one);
    clock.advance(72 * HOUR);
    expect(people.acceptInvite(one, LIA, tokenOf(mail))).toBeNull();
  });

  it("does not serve once the person's address changed", async () => {
    const { people, channel, mail, clock, db, admin, lia } = fixture(), at = channel().id, change = createEmailChange(identityContext(db, mail, clock.now));
    await people.invite(admin, lia, at);
    const token = tokenOf(mail);
    const link = issueLink(db, { kind: "email-confirm", personId: lia, createdBy: lia, newEmail: "lia.new@acme.test" }, clock.now());
    expect(change.confirm({ token: link.token }, CLIENT)).toEqual({ status: "done" });
    expect(people.acceptInvite(at, LIA, token)).toBeNull();
    expect(emailProven(db, lia)).toBe(true);
  });

  it("does not come back with a person who was disabled and let in again", async () => {
    const { people, channel, mail, db, admin, lia } = fixture(), at = channel().id;
    await people.invite(admin, lia, at);
    changePerson(db, admin, lia, { state: "disabled" });
    changePerson(db, admin, lia, { state: "active" });
    expect(people.acceptInvite(at, LIA, tokenOf(mail))).toBeNull();
  });

  it("over an identity that is someone else's is refused, and still serves the right one", async () => {
    const { people, channel, linked, mail, admin, bo } = fixture(), at = channel().id;
    await linked(at);
    await people.invite(admin, bo, at);
    expect(people.acceptInvite(at, LIA, tokenOf(mail))).toEqual({ is: "taken" });
    expect(people.acceptInvite(at, EVE, tokenOf(mail))).toEqual({ is: "invited" });
  });

  it("says that a person never came in only when that is what is missing, and only to who manages the channel", async () => {
    const { people, messengers, reach, db, admin, lia, bo } = fixture();
    const only = messengers.add(admin, { kind: "simulated", name: "Own bots", place: { at: "company" }, default: { own: true } }), at = messengers.change(admin, only.id, 1, { on: true }).id;
    const other = messengers.change(admin, messengers.add(admin, { kind: "simulated", name: "Orders", place: { at: "company" }, default: { bot: "orders" } }).id, 1, { on: true }).id;
    expect(await refusal(() => people.invite(admin, bo, at)), "with no bot of their own yet").toBe("never-in");
    expect(await refusal(() => people.invite(admin, lia, at))).toBe("done");
    expect(await refusal(() => people.invite(lia, bo, at)), "Security: nobody else learns of it").not.toBe("never-in");
    reach.delete(bo);
    expect(await refusal(() => people.invite(admin, bo, other)), "coming in would change nothing").toBe("person");
    changePerson(db, admin, bo, { state: "disabled" });
    expect(await refusal(() => people.invite(admin, bo, at))).toBe("person");
    expect(await refusal(() => people.invite(admin, "nobody", at))).toBe("person");
    const mine = messengers.change(lia, messengers.add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } }).id, 1, { on: true });
    expect(await refusal(() => people.invite(lia, admin, mine.id))).toBe("person");
  });

  it("is only for who manages the channel, to an active person it serves, and leaves nothing when it cannot be sent", async () => {
    const { people, channel, messengers, mail, db, admin, lia, bo } = fixture(), at = channel().id;
    const mine = messengers.change(lia, messengers.add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } }).id, 1, { on: true });
    expect(await refusal(() => people.invite(lia, bo, at))).toBe("missing");
    expect(await refusal(() => people.invite(lia, bo, mine.id))).toBe("person");
    expect(await refusal(() => people.invite(lia, lia, mine.id))).toBe("done");
    expect(await refusal(() => people.invite(admin, lia, at, "of-lia"))).toBe("target");
    expect(await refusal(() => people.invite(admin, "nobody", at))).toBe("person");
    const before = Number(db.prepare("SELECT count(*) AS n FROM messenger_codes").get()!.n);
    vi.spyOn(mail, "sendAwaited").mockResolvedValueOnce(false);
    expect(await refusal(() => people.invite(admin, bo, at))).toBe("mail");
    expect(db.prepare("SELECT count(*) AS n FROM messenger_codes").get()!.n).toBe(before);
  });
});

describe("someone the service did not say who is", () => {
  const PASSING: Sender = { id: "day/1", passing: true, phone: LIA.phone! };

  it("takes no invitation and offers no code, and is told nothing of it, so whoever they turn out to be still can", async () => {
    const { people, channel, mail, admin, lia, db, refOf } = fixture(), at = channel().id;
    await people.invite(admin, lia, at);
    const token = tokenOf(mail), { code } = people.startCode(lia, at);
    expect(people.acceptInvite(at, PASSING, token)).toBeNull();
    expect(people.offerCode(at, PASSING, code)).toBe("none");
    expect(db.prepare("SELECT count(*) AS n FROM messenger_codes WHERE offered_at IS NOT NULL").get()!.n).toBe(0);
    expect(people.personOf("one", refOf(PASSING))).toBeNull();
    expect(people.offerCode(at, LIA, code)).toBe("offered");
    expect(people.acceptInvite(at, EVE, token)).toEqual({ is: "invited" });
  });

  it("is linked by nobody's hand either", async () => {
    const { people, channel, admin, lia, refOf } = fixture(), at = channel().id;
    expect(await refusal(() => people.bindByHand(admin, at, PASSING, lia))).toBe("passing");
    expect(people.personOf("one", refOf(PASSING))).toBeNull();
  });
});

describe("a link made by hand", () => {
  it("tells the person, on the web and by e-mail", async () => {
    const { people, channel, mail, admin, lia, refOf, told } = fixture(), at = channel().id;
    people.bindByHand(admin, at, LIA, lia);
    expect(people.personOf("one", refOf(LIA))).toBe(lia);
    expect(told).toEqual([[lia, { how: "hand", channel: "Sales" }]]);
    expect(mail.sent.map(({ kind, to }) => [kind, to])).toEqual([["messenger-linked", "lia@acme.test"]]);
    expect(people.of(lia).linked).toMatchObject([{ how: "hand", name: "Lia Souza" }]);
  });

  it("makes nobody pass for someone above them, and none on a channel of one's own", async () => {
    const { people, channel, messengers, admin, owner, lia, bo } = fixture(), at = channel().id;
    expect(await refusal(() => people.bindByHand(admin, at, EVE, owner))).toBe("denied");
    expect(await refusal(() => people.bindByHand(owner, at, EVE, admin))).toBe("done");
    expect(await refusal(() => people.bindByHand(admin, at, LIA, admin))).toBe("done");
    const mine = messengers.add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } });
    expect(await refusal(() => people.bindByHand(lia, mine.id, { id: "x" }, bo))).toBe("denied");
    expect(await refusal(() => people.bindByHand(bo, at, { id: "x" }, bo))).toBe("missing");
  });

  it("asks for the proven e-mail too, and for an identity that is nobody's", async () => {
    const bare = fixture({ proven: false });
    expect(await refusal(() => bare.people.bindByHand(bare.admin, bare.channel().id, LIA, bare.lia))).toBe("email");
    const { people, channel, linked, admin, bo } = fixture(), at = channel().id;
    await linked(at);
    expect(await refusal(() => people.bindByHand(admin, at, LIA, bo))).toBe("taken");
  });
});

it("every link is recorded and told by e-mail, and no code, token, id, phone or name is in the clear anywhere", async () => {
  const lines: string[] = [];
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...said) => { lines.push(said.join(" ")); });
  try {
    const { people, channel, linked, mail, db, admin, lia, bo, audited } = fixture(), at = channel().id, first = await linked(at);
    await people.invite(admin, bo, at);
    const token = /start=([\w-]+)/.exec(mail.sent.at(-1)!.text)![1]!;
    people.acceptInvite(at, EVE, token);
    await people.confirmCode(bo, people.of(bo).codes[0]!.id);
    people.unbind(lia, first.is === "linked" ? first.id : "");
    const { code } = people.startCode(lia, at);
    people.offerCode(at, LIA, code);
    expect(audited().map(({ event, actor, target }) => [event, actor, target])).toEqual([
      ["agents.messenger-person-linked", lia, lia], ["agents.messenger-invited", admin, bo], ["agents.messenger-person-linked", bo, bo], ["agents.messenger-person-unlinked", lia, lia],
    ]);
    expect(mail.sent.filter(({ kind }) => kind === "messenger-linked").map(({ to }) => to)).toEqual(["lia@acme.test", "bo@acme.test"]);
    const kept = dump(db) + lines.join("\n");
    // The whole national number: a piece of it, as "98765", turns up inside the clock's milliseconds.
    for (const secret of [token, LIA.id, LIA.phone!.slice(3), "Lia Souza", EVE.id]) expect(kept.includes(secret), secret).toBe(false);
    expect(db.prepare("SELECT count(*) AS n FROM messenger_codes WHERE code_ref = ?").get(code)!.n).toBe(0);
  } finally { vi.restoreAllMocks(); }
});

describe("an account of the person's", () => {
  it("is told to them alone, with the channels it is of", async () => {
    const { people, channel, linked, lia, bo, refOf, db } = fixture(), at = channel().id, other = channel("Support").id;
    channel("Far", { space: "two" });
    await linked(at);
    const id = people.of(lia).linked[0]!.id;
    expect(people.accountOf(lia, id)).toEqual({ ref: refOf(LIA), phone: LIA.phone, channels: [at, other] });
    expect([people.accountOf(bo, id), people.accountOf(lia, "gone")]).toEqual([null, null]);
    db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(lia);
    expect(people.accountOf(lia, id)).toBeNull();
  });
});

describe("who is linked on a channel", () => {
  it("is who has an account that wrote there, as its contacts say, and nobody only because the space is the same", async () => {
    const { people, channel, linked, wrote, refOf, lia, bo, db } = fixture(), [one, two] = [channel("One").id, channel("Two").id];
    await linked(one); await linked(one, bo, EVE);
    expect(people.linkedOn(one)).toEqual([]);
    for (const sender of [LIA, EVE]) wrote.add(`${one} ${refOf(sender)}`);
    expect([people.linkedOn(one).sort(), people.linkedOn(two), people.linkedOn("none")]).toEqual([[lia, bo].sort(), [], []]);
    changePerson(db, "cli", bo, { state: "disabled" });
    expect(people.linkedOn(one)).toEqual([lia]);
  });

  it("is each person once, and still them while they are to confirm it again", async () => {
    const { people, channel, linked, wrote, refOf, lia, moves } = fixture(), at = channel().id;
    await linked(at); await linked(at, lia, EVE);
    for (const sender of [LIA, EVE]) wrote.add(`${at} ${refOf(sender)}`);
    moves(at);
    expect(people.linkedOn(at)).toEqual([lia]);
  });
});

describe("a link undone by who manages the channel", () => {
  /** Lia is linked on `at`, and wrote there. */
  const known = async (f: ReturnType<typeof fixture>, at: string, who = f.lia, sender = LIA, where = "one") => { await f.linked(at, who, sender); f.wrote.add(`${at} ${f.refOf(sender, where)}`); };

  it("leaves the account a stranger's on every channel of its space, own ones too, and says so to its person", async () => {
    const f = fixture(), at = f.channel("One").id;
    f.channel("Two"); f.channel("Far", { space: "far" });
    const own = f.messengers.add(f.lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } });
    f.messengers.change(f.lia, own.id, 1, { on: true });
    await known(f, at); f.told.length = 0;
    expect(f.people.speakingFor(at, f.lia)).toEqual([f.refOf(LIA)]);
    f.people.unlinkFrom(f.admin, at, f.lia);
    expect([f.people.speaks(at, "one", f.refOf(LIA)), f.people.speaks(own.id, "one", f.refOf(LIA)), f.people.speakingFor(at, f.lia), f.people.speakingFor(own.id, f.lia)]).toEqual([null, null, [], []]);
    expect(f.told).toEqual([["undone", f.lia, { channel: "One", channels: ["One", "Two", "Mine"] }]]);
    expect(f.audited().at(-1)).toMatchObject({ event: "agents.messenger-person-unlinked", actor: f.admin, target: f.lia, details: { channel: "One", channelId: at } });
  });

  it("takes every account the person has there, and none of another space or person", async () => {
    const f = fixture(), at = f.channel("One").id, far = f.channel("Far", { space: "far" }).id;
    await known(f, at); await f.linked(at, f.lia, EVE); await f.linked(far); await known(f, at, f.bo, { id: "tg-bo" });
    f.people.unlinkFrom(f.admin, at, f.lia);
    expect([f.people.speakingFor(at, f.lia), f.people.speakingFor(far, f.lia).length, f.people.speakingFor(at, f.bo).length]).toEqual([[], 1, 1]);
  });

  it("ends what was open for that account, so a late yes links it no more", async () => {
    const f = fixture(), at = f.channel("One").id, other = f.channel("Two").id;
    await known(f, at);
    const code = f.people.startCode(f.lia, other);
    f.people.offerCode(other, LIA, code.code);
    f.moves(at);
    await f.people.invite(f.admin, f.lia, at);
    expect(f.people.acceptInvite(at, LIA, tokenOf(f.mail))).toEqual({ is: "invited" });
    const open = f.people.of(f.lia).codes.map(({ id }) => id);
    expect(open).toHaveLength(2);
    f.people.unlinkFrom(f.admin, at, f.lia);
    for (const id of open) expect(await refusal(() => f.people.confirmCode(f.lia, id))).toBe("code");
    expect(f.people.speakingFor(at, f.lia)).toEqual([]);
  });

  it("is refused alike to who does not manage it, on someone's own channel, and of who is not there", async () => {
    const f = fixture(), at = f.channel("One").id, two = f.channel("Two").id;
    const own = f.messengers.add(f.lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } }).id;
    await known(f, at); f.wrote.add(`${own} ${f.refOf(LIA)}`); f.told.length = 0;
    for (const [by, channel, person] of [[f.bo, at, f.lia], [f.lia, at, f.lia], [f.admin, own, f.lia], [f.lia, own, f.lia], [f.admin, two, f.lia], [f.admin, at, f.bo], [f.admin, at, "nobody"], [f.admin, "none", f.lia]] as const) {
      expect(await refusal(() => f.people.unlinkFrom(by, channel, person)), `${channel} ${person}`).toBe("missing");
    }
    expect([f.people.speakingFor(at, f.lia).length, f.told]).toEqual([1, []]);
  });
});

it("says on which channels a person is no longer linked, and only once no account of theirs is left there", async () => {
  const f = fixture(), at = f.channel("One").id, two = f.channel("Two").id, far = f.channel("Far", { space: "far" }).id;
  await f.linked(at); await f.linked(at, f.lia, EVE); await f.linked(far);
  f.wrote.add(`${at} ${f.refOf(LIA)}`);
  const linkOf = (sender: Sender) => String(f.db.prepare("SELECT id FROM messenger_people WHERE space = 'one' AND ref = ?").get(f.refOf(sender))!.id);
  f.people.unbind(f.lia, linkOf(EVE));
  expect(f.left, "the other account still speaks for them").toEqual([]);
  await f.linked(at, f.lia, EVE);
  f.people.unlinkFrom(f.admin, at, f.lia);
  expect(f.left.splice(0).sort()).toEqual([[f.lia, at], [f.lia, two]].sort());
  expect(await refusal(() => f.people.unlinkFrom(f.admin, at, f.lia))).toBe("missing");
  await f.linked(at);
  f.people.unbind(f.lia, linkOf(LIA));
  expect(f.left.sort()).toEqual([[f.lia, at], [f.lia, two]].sort());
});

it("says that the map changed once at each write, and never at a reading", async () => {
  const f = fixture(), at = f.channel().id;
  const wakes = async (work: () => unknown) => { vi.mocked(studioChanged).mockClear(); await work(); return vi.mocked(studioChanged).mock.calls.length; };
  let asked = f.people.startCode(f.lia, at);
  expect(await wakes(() => f.people.offerCode(at, LIA, asked.code)), "a code offered").toBe(1);
  expect(await wakes(() => f.people.refuseCode(f.lia, asked.id)), "said no to").toBe(1);
  asked = f.people.startCode(f.lia, at);
  f.people.offerCode(at, LIA, asked.code);
  expect(await wakes(() => f.people.confirmCode(f.lia, asked.id)), "said yes to").toBe(1);
  f.wrote.add(`${at} ${f.refOf(LIA)}`);
  expect(await wakes(() => { f.people.of(f.lia); f.people.linkedOn(at); f.people.speakingFor(at, f.lia); f.people.personOf("one", f.refOf(LIA)); f.people.offerCode(at, EVE, "hello"); }), "readings").toBe(0);
  f.moves(at);
  expect(await wakes(() => f.people.askAgain(at, LIA)), "asked again").toBe(1);
  expect(await wakes(() => f.people.askAgain(at, LIA)), "already asked").toBe(0);
  expect(await wakes(() => f.people.unlinkFrom(f.admin, at, f.lia)), "undone").toBe(1);
  expect(await wakes(() => refusal(() => f.people.unlinkFrom(f.admin, at, f.lia))), "refused").toBe(0);
  expect(await wakes(() => f.people.bindByHand(f.admin, at, LIA, f.lia)), "by hand").toBe(1);
  expect(await wakes(() => f.people.unbind(f.lia, f.people.of(f.lia).linked[0]!.id)), "undone by its person").toBe(1);
  expect(await wakes(() => f.people.invite(f.admin, f.lia, at)), "invited").toBe(1);
  expect(await wakes(() => f.people.acceptInvite(at, LIA, tokenOf(f.mail))), "opened").toBe(1);
  expect(await wakes(() => f.people.acceptInvite(at, LIA, tokenOf(f.mail))), "opened again").toBe(0);
  // Already theirs: opening the invitation asks for no yes, and it is used up.
  await f.people.confirmCode(f.lia, f.people.of(f.lia).codes[0]!.id);
  await f.people.invite(f.admin, f.lia, at);
  expect(await wakes(() => f.people.acceptInvite(at, LIA, tokenOf(f.mail))), "opened by who is linked").toBe(1);
  f.mail.sendAwaited = async () => false;
  // It was open for a moment, and is not any more.
  expect(await wakes(() => refusal(() => f.people.invite(f.admin, f.lia, at))), "not sent").toBe(2);
});

describe("the channels of the person's own", () => {
  it("say which was asked for them, only while it serves them and is not linked", async () => {
    const { people, channel, linked, wished, lia, bo, reach } = fixture(), at = channel().id;
    wished.set(bo, [at, "gone"]); wished.set(lia, [at]);
    expect(people.of(bo).channels).toEqual([{ id: at, name: "Sales", kind: "simulated", linked: false, asked: true }]);
    reach.delete(bo);
    expect(people.of(bo).channels).toEqual([]);
    reach.add(bo);
    expect(people.of(bo).channels).toMatchObject([{ asked: true }]);
    await linked(at);
    expect(people.of(lia).channels).toEqual([{ id: at, name: "Sales", kind: "simulated", linked: true }]);
  });

  it("say which is to be confirmed again, when no account of theirs there still stands", async () => {
    const { people, channel, linked, lia, moves } = fixture(), at = channel().id;
    await linked(at);
    moves(at);
    expect(people.of(lia).channels).toEqual([{ id: at, name: "Sales", kind: "simulated", linked: true, again: true }]);
    await linked(at, lia, EVE);
    expect(people.of(lia).channels).toEqual([{ id: at, name: "Sales", kind: "simulated", linked: true }]);
  });
});

describe("an identity, once the channel is of another account", () => {
  const moved = async () => {
    const f = fixture(), at = f.channel().id, link = await f.linked(at);
    f.moves(at);
    return { ...f, at, link, now: () => f.people.speaks(at, "one", f.refOf(LIA)) };
  };

  it("speaks for nobody until its person says yes on the web, and is asked about once", async () => {
    const { people, at, lia, now, told, clock, refOf, audited } = await moved(), before = told.length;
    expect([now(), people.personOf("one", refOf(LIA))], "it is still theirs").toEqual([null, lia]);
    expect(people.of(lia).codes, "nobody wrote yet").toEqual([]);
    expect([people.askAgain(at, LIA), people.askAgain(at, LIA), people.askAgain(at, EVE)]).toEqual(["asked", "waits", null]);
    expect(told.slice(before)).toEqual([["asked", lia, { channel: "Sales", how: "again" }]]);
    const [asked] = people.of(lia).codes;
    expect(asked).toEqual({ id: expect.any(String), channel: at, kind: "simulated", name: "Sales", at: clock.now(), until: clock.now() + 24 * HOUR, how: "again", from: { name: "Lia Souza", phoneEnd: "4321" } });
    expect(await people.confirmCode(lia, asked!.id)).toMatchObject({ is: "linked" });
    expect([now(), people.askAgain(at, LIA), people.of(lia).codes]).toEqual([lia, null, []]);
    expect(audited().at(-1)).toMatchObject({ event: "agents.messenger-person-linked", actor: lia, target: lia, details: { channel: "Sales", how: "again" } });
  });

  it("is asked about again after a day with no answer", async () => {
    const { people, at, clock, lia } = await moved();
    people.askAgain(at, LIA);
    clock.advance(24 * HOUR);
    expect(people.of(lia).codes).toEqual([]);
    expect([people.askAgain(at, LIA), people.of(lia).codes.length]).toEqual(["asked", 1]);
  });

  it("is let go by the no", async () => {
    const { people, at, lia, now, refOf, audited } = await moved();
    people.askAgain(at, LIA);
    people.refuseCode(lia, people.of(lia).codes[0]!.id);
    expect([now(), people.personOf("one", refOf(LIA)), people.of(lia).linked, people.askAgain(at, LIA)]).toEqual([null, null, [], null]);
    expect(audited().at(-1)).toMatchObject({ event: "agents.messenger-person-unlinked", actor: lia, target: lia });
  });

  it("is answered for by its person alone, not even by who manages the channel", async () => {
    const { people, at, lia, bo, owner, now } = await moved();
    people.askAgain(at, LIA);
    const { id } = people.of(lia).codes[0]!;
    for (const who of [bo, owner]) {
      expect(await refusal(() => people.confirmCode(who, id))).toBe("code");
      expect(await refusal(() => people.refuseCode(who, id))).toBe("code");
    }
    await refusal(() => people.bindByHand(owner, at, LIA, lia));
    expect(now()).toBeNull();
  });

  it("does not come back by a yes given after an admin undid it", async () => {
    const { people, at, lia, owner, link, now, refOf } = await moved();
    people.askAgain(at, LIA);
    const { id } = people.of(lia).codes[0]!;
    if (link.is !== "linked") throw new Error("not linked");
    people.unbind(owner, link.id);
    expect(await refusal(() => people.confirmCode(lia, id))).toBe("code");
    expect([now(), people.personOf("one", refOf(LIA))]).toEqual([null, null]);
  });

  it("is not asked of who linked after it, nor on a channel that did not change", async () => {
    const { people, at, bo, linked, channel, refOf, lia } = await moved(), other = channel("Support").id;
    await linked(at, bo, EVE);
    expect([people.speaks(at, "one", refOf(EVE)), people.askAgain(at, EVE)]).toEqual([bo, null]);
    expect([people.speaks(other, "one", refOf(LIA)), people.askAgain(other, LIA)]).toEqual([lia, null]);
  });

  it("is confirmed too by a code or an invitation of its person, by the same yes and not before", async () => {
    const byCode = await moved();
    await byCode.linked(byCode.at);
    expect(byCode.now()).toBe(byCode.lia);
    const { people, at, lia, admin, mail, now } = await moved();
    await people.invite(admin, lia, at);
    expect(people.acceptInvite(at, LIA, /start=([\w-]+)/.exec(mail.sent.at(-1)!.text)![1]!)).toEqual({ is: "invited" });
    expect(now()).toBeNull();
    await people.confirmCode(lia, people.of(lia).codes[0]!.id);
    expect(now()).toBe(lia);
  });

  it("asks two accounts of one person apart", async () => {
    const { people, at, lia, linked, moves } = await moved();
    await linked(at, lia, EVE);
    moves(at);
    expect([people.askAgain(at, LIA), people.askAgain(at, EVE), people.askAgain(at, LIA), people.of(lia).codes.length]).toEqual(["asked", "asked", "waits", 2]);
  });
});

describe("an account the service says is now another", () => {
  const NEW: Sender = { id: "tg-new", phone: "+5511987654321" };
  const rows = (db: DatabaseSync) => db.prepare("SELECT count(*) AS n FROM messenger_renames").get()!.n;
  const open = async () => {
    const f = fixture(), at = f.channel().id;
    await f.linked(at);
    f.told.length = 0;
    return { ...f, at };
  };

  it("speaks for nobody by the old id or the new one until its person says yes", async () => {
    const { people, db, at, lia, refOf } = await open();
    expect(people.renamed(at, LIA.id, NEW)).toBe(lia);
    expect([people.speaks(at, "one", refOf(LIA)), people.speaks(at, "one", refOf(NEW))]).toEqual([null, null]);
    expect(people.speakingFor(at, lia)).toEqual([]);
    expect(people.renamed(at, LIA.id, NEW), "said again, it changes nothing").toBe(lia);
    expect(rows(db)).toBe(1);
  });

  it("asks the person on the web once, and yes moves the link to the new id", async () => {
    const { people, db, at, lia, refOf, told, clock } = await open();
    people.renamed(at, LIA.id, NEW);
    expect(people.askRename(at, NEW.id)).toBe(true);
    expect(people.askRename(at, NEW.id), "asked already").toBe(false);
    expect(told).toEqual([["asked", lia, { channel: "Sales", how: "again" }]]);
    const [code] = people.of(lia).codes;
    expect(code).toMatchObject({ how: "again", until: clock.now() + 24 * HOUR, from: { phoneEnd: "4321" } });
    expect((await people.confirmCode(lia, code!.id)).is).toBe("linked");
    expect([people.speaks(at, "one", refOf(LIA)), people.speaks(at, "one", refOf(NEW))]).toEqual([null, lia]);
    expect(people.of(lia).linked).toHaveLength(1);
    expect(rows(db)).toBe(0);
    expect(dump(db)).not.toContain("tg-new");
    expect(JSON.stringify(db.prepare("SELECT * FROM messenger_renames").all())).not.toContain("9876");
  });

  it("is nobody's by either id after a no, or after a day", async () => {
    for (const end of ["no", "day"] as const) {
      const { people, db, at, lia, refOf, clock } = await open();
      people.renamed(at, LIA.id, NEW);
      people.askRename(at, NEW.id);
      if (end === "no") people.refuseCode(lia, people.of(lia).codes[0]!.id);
      else {
        clock.advance(24 * HOUR - 1);
        expect(people.expireRenames()).toEqual([]);
        clock.advance(1);
        expect(people.expireRenames()).toEqual([{ channel: at, toRef: refOf(NEW) }]);
      }
      expect([people.speaks(at, "one", refOf(LIA)), people.speaks(at, "one", refOf(NEW))], end).toEqual([null, null]);
      expect(people.of(lia).linked, end).toEqual([]);
      expect(people.of(lia).codes, end).toEqual([]);
      expect(rows(db), end).toBe(0);
    }
  });

  it("keeps enough to finish after a restart, and follows a second change from the first id", async () => {
    const { people, db, at, lia, refOf } = await open(), LATER: Sender = { id: "tg-later" };
    people.renamed(at, LIA.id, NEW);
    expect(people.openRenames()).toEqual([{ channel: at, fromRef: refOf(LIA), to: NEW, person: lia }]);
    expect(people.renamed(at, NEW.id, LATER)).toBe(lia);
    expect(people.openRenames()).toEqual([{ channel: at, fromRef: refOf(LIA), to: LATER, person: lia }]);
    expect(rows(db)).toBe(1);
    expect([people.speaks(at, "one", refOf(LIA)), people.speaks(at, "one", refOf(LATER))]).toEqual([null, null]);
  });

  it("asks again who writes by the new id with no question open, and lets the message go on as of someone unknown", async () => {
    const { people, at, lia, told } = await open();
    people.renamed(at, LIA.id, NEW);
    expect(people.askAgain(at, NEW)).toBeNull();
    expect(told).toEqual([["asked", lia, { channel: "Sales", how: "again" }]]);
    expect(people.askAgain(at, NEW)).toBeNull();
    expect(told).toHaveLength(1);
  });

  it("asks nothing when the new id is already somebody else's", async () => {
    const { people, db, at, bo, lia, refOf, linked } = await open();
    await linked(at, bo, EVE);
    expect(people.renamed(at, LIA.id, EVE)).toBeNull();
    expect(rows(db)).toBe(0);
    expect([people.speaks(at, "one", refOf(LIA)), people.speaks(at, "one", refOf(EVE))]).toEqual([lia, bo]);
  });

  it("is not asked about once its day is over", async () => {
    const { people, at, told, clock } = await open();
    people.renamed(at, LIA.id, NEW);
    clock.advance(24 * HOUR);
    expect(people.askRename(at, NEW.id)).toBe(false);
    expect(told).toEqual([]);
  });

  it("is nothing for who is linked to nobody, and the admin's unlink closes what is open", async () => {
    const { people, db, at, lia, admin, refOf } = await open();
    expect(people.renamed(at, "tg-nobody", NEW)).toBeNull();
    expect(people.renamed(at, LIA.id, { ...NEW, passing: true }), "an id that will be nobody's tomorrow").toBeNull();
    expect(rows(db)).toBe(0);
    people.renamed(at, LIA.id, NEW);
    people.askRename(at, NEW.id);
    people.unbind(admin, String(db.prepare("SELECT id FROM messenger_people").get()!.id));
    expect(rows(db)).toBe(0);
    expect(people.of(lia).codes).toEqual([]);
    expect(people.speaks(at, "one", refOf(NEW))).toBeNull();
  });
});
