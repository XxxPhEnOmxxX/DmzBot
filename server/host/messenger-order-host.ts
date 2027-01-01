// The order of a person to write first to someone outside, put together with what the server knows (messenger-order.ts,
// messenger-recipient.ts): where it may go now, what it is about, and what they are told as it goes.
import type { MessengerChannel, Messengers } from "../identity/messengers.ts";
import { permissionGaps } from "../messengers/abilities.ts";
import type { Blocks } from "../messengers/blocks.ts";
import type { MessengerDb } from "../messengers/db.ts";
import type { MessengerAbilities } from "../messengers/driver.ts";
import type { Finder } from "../messengers/finder.ts";
import type { Introduce } from "../messengers/introduction.ts";
import { createMatters } from "../messengers/matters.ts";
import type { Outbox } from "../messengers/outbox.ts";
import { numberOf } from "../messengers/phone.ts";
import { permits, ruleOf, type StartOrigin } from "../messengers/start-rule.ts";
import { neverStarted, type StartLimits, type Starts, WENT } from "../messengers/starts.ts";
import { createWho } from "../messengers/who.ts";
import { openSender } from "../messengers/sender.ts";
import { serverLine } from "../server-lines.ts";
import { createAutomationStart, type AutomationTurn } from "./messenger-automation-start.ts";
import { createMessengerOrder, type MessengerOrderDeps, type OrderAsk, type OrderedStart, type OrderEnd, type OrderTurn, type Told } from "./messenger-order.ts";
import { createPendingOrders } from "./messenger-order-pending.ts";
import { createRecipients } from "./messenger-recipient.ts";
import { createMessengerSource, type MessengerSourceDeps } from "./messenger-source.ts";

type Order = Extract<StartOrigin, { way: "order" }>;
type Automation = Extract<StartOrigin, { way: "automation" }>;
const DAY = 86_400_000;

export interface OrderHostDeps extends Pick<MessengerOrderDeps, "originOf" | "readOf" | "personOf" | "language" | "introductionNeeded" | "templatesOn" | "restored"> {
  /** Tells a user of the bot, in their own conversation with it. False: there is none. */
  toUser(asked: { person: string; bot: string; text: string; origin: Order | Automation }): boolean;
  /** What lets an automation write first (spec 2026-12-27-97, U2); absent, none does. `refused`: tells who answers for it. */
  automation?: Pick<MessengerSourceDeps, "mandate" | "events" | "answered" | "changed"> & { refused(turn: AutomationTurn, why?: "no-country" | "invalid-number" | "no-consent"): void };
  store: MessengerOrderDeps["store"];
  db: Pick<MessengerDb, "db" | "seal" | "open" | "refOf">;
  messengers: { channels(): readonly MessengerChannel[]; linkFor: Messengers["linkFor"] };
  service(channel: string): { space: string; can: MessengerAbilities };
  findIn(channel: string): Finder | null;
  registersByPhone?(channel: string): boolean;
  blocks: Blocks;
  limits: StartLimits;
  start: Starts["start"];
  introduce: Introduce;
  onOutcome: Outbox["onOutcome"];
  cancel: Outbox["cancel"];
  personAt(channel: string, space: string, ref: string): string | null;
  dataDir: string;
  taken(channel: string, bot: string, contact: string): boolean;
  /** The id of who has this key; null: they are not active any more. */
  idOf(key: string): string | null;
  /** Whether they may use the bot, and whether they edit or operate it. */
  uses(key: string, bot: string): boolean;
  keeps(key: string, bot: string): boolean;
}

/** Who already talks with the bot on the channel by that number, however each side wrote it (`numberOf`). */
export function contactByNumber(store: Pick<MessengerDb, "db" | "open">, channel: string, bot: string, phone: string): string | null {
  const wanted = numberOf(phone);
  const row = wanted && store.db.prepare("SELECT k.id, k.sealed FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.channel = ? AND v.kind = 'direct' AND (v.owner IS NULL OR v.owner = ?)").all(channel, bot)
    .find((one) => numberOf(openSender(store, "contact", String(one.id), one.sealed as Uint8Array)?.phone ?? "") === wanted);
  return row ? String(row.id) : null;
}

export function createOrderHost(deps: OrderHostDeps) {
  const { db, messengers, service, store } = deps, matters = createMatters(db, deps.cancel);
  const recipients = createRecipients({
    store: db, blocks: deps.blocks, limits: deps.limits, taken: deps.taken, personOf: deps.personAt, spaceOf: (channel) => service(channel).space, who: createWho({ store: db, spaceOf: (channel) => service(channel).space, personOf: deps.personAt }),
    findIn: deps.findIn, registersByPhone: deps.registersByPhone,
  });
  /** The links that let this person's order, or this automation of theirs, go out; with nobody, those that would let
   * someone's order. */
  function open(bot: string, person: string | null, automation?: string) {
    const id = person === null ? null : deps.idOf(person);
    if (person !== null && (id === null || !deps.uses(person, bot))) return [];
    return messengers.channels().flatMap((channel) => {
      const link = channel.on ? messengers.linkFor(channel.id, bot, id ?? undefined) : null;
      if (!link?.permissions.includes("write-contact")) return [];
      const { can } = service(channel.id), rule = ruleOf(link);
      const origin: Order | Automation | null = person === null ? null : automation === undefined ? { way: "order", person } : { way: "automation", person, automation };
      if (permissionGaps(can)["write-contact"] || !(origin === null ? rule.ways.includes(automation === undefined ? "order" : "automation") : permits(rule, origin, (one) => deps.keeps(one, bot)))) return [];
      return [{ channel, link, rule, can }];
    });
  }

  function start({ conversation, bot, origin, text, matter: title, thread, open: known, relation, template, notBefore, sends, again }: Omit<OrderedStart, "origin"> & { origin: Order | Automation }): ReturnType<MessengerOrderDeps["start"]> {
    const matter = known ?? matters.open({ conversation, bot, person: origin.person, thread, title, text });
    let done: ReturnType<Starts["start"]> | undefined;
    try {
      done = deps.start({ conversation, purpose: "to-contact", bot, origin, matter, text, ...(again ? { again } : {}), ...(relation ? { relation } : {}), ...(template ? { template } : {}), ...(notBefore === undefined ? {} : { notBefore }), ...(sends === undefined ? {} : { sends }) });
      if (done.ok) { matters.began(conversation, bot); matters.wrote(matter, text); }
      return done;
    } finally { if (!done?.ok && known === undefined) matters.drop(matter); }
  }

  /** The row of whom a card is for, by what is already known here: the service is asked nothing before the yes. */
  function contactOf(conversation: string | null, channel: string, bot: string, phone?: string): string | null {
    if (conversation !== null) return String(db.db.prepare("SELECT contact FROM conversations WHERE id = ?").get(conversation)?.contact ?? "") || null;
    return phone === undefined ? null : contactByNumber(db, channel, bot, phone);
  }

  const pending = createPendingOrders(deps.dataDir, (conversation) => contactOf(conversation, "", ""));
  const waysOf = (bot: string, person: string, automation?: string) => open(bot, person, automation).map(({ channel, can }) => ({ channel: channel.id, name: channel.name, finds: can.starts !== "never" && (deps.findIn(channel.id) !== null || Boolean(deps.registersByPhone?.(channel.id))), templates: can.starts === "template" }));
  async function reach({ channel, bot, by, ...asked }: Parameters<MessengerOrderDeps["reach"]>[0], automation?: string) {
    const way = open(bot, by, automation).find((one) => one.channel.id === channel);
    return way ? await recipients.reach({ ...asked, channel, bot, by, link: way.link.id, perDay: way.rule.perDay }) : { is: "no" as const, why: "unreachable" as const };
  }
  /** By who wrote first and what may still reach someone (starts.ts, `WENT`), whatever the channel. */
  function writtenToday(automation: string, channel: string, bot: string, phone: string): { people: number; among: boolean } {
    const rows = db.db.prepare(`SELECT DISTINCT contact FROM (${WENT} AND s.way = 'automation' AND s.by = ? AND o.purpose IS NOT 'notify-user') WHERE time > ?`).all(automation, Date.now() - DAY);
    const contact = contactOf(null, channel, bot, phone);
    return { people: rows.length, among: contact !== null && rows.some((row) => row.contact === contact) };
  }
  const allowed = deps.automation, automated = allowed && createAutomationStart({
    proves: (turn, automation, phone) => createMessengerSource({ mandate: allowed.mandate, runOf: () => (turn as AutomationTurn).run?.() ?? null, events: allowed.events, answered: allowed.answered, changed: allowed.changed })(turn, automation, phone),
    perDay: (automation) => allowed.mandate(automation)?.writeOutside?.perDay, outsideRule: (turn, why) => allowed.refused(turn, why === "no-country" || why === "invalid-number" || why === "no-consent" ? why : undefined),
    agreed: (automation) => allowed.mandate(automation)?.writeOutside?.agreed === true,
    writtenToday, ways: waysOf, templatesOn: deps.templatesOn, start: (asked) => start(asked), toUser: deps.toUser,
    reach: ({ automation, ...asked }) => reach(asked, automation),
  });

  const order = createMessengerOrder({
    ...deps, start, sees: deps.keeps, pending, named: recipients.named,
    introduce: ({ conversation, channel, phone, ...asked }) => deps.introduce({ ...asked, channel, contact: contactOf(conversation, channel, asked.bot, phone) }),
    owesStop: (conversation) => neverStarted(db.db, String(contactOf(conversation, "", ""))),
    ways: (bot, person) => waysOf(bot, person),
    openMatter: ({ matter, ...asked }) => matters.find({ ...asked, title: matter }),
    mine: (bot, person, title) => matters.theirs(bot, person, title).map(({ id, conversation }) => {
      const row = db.db.prepare("SELECT k.id, k.sealed FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(conversation);
      return { id, name: (row && openSender(db, "contact", String(row.id), row.sealed as Uint8Array)?.name) || "?" };
    }),
    end: (id) => { matters.close(id, "asked"); },
    reach: (asked) => reach(asked),
  });
  /** Whether whom a conversation is with asked for no more, there or on another channel their wish reaches. */
  const askedIn = (conversation: string): boolean => {
    const place = db.db.prepare("SELECT channel, contact FROM conversations WHERE id = ?").get(conversation);
    return place !== undefined && place.contact !== null && deps.blocks.standing(String(place.channel), String(place.contact)).asked !== null;
  };
  deps.blocks.onWish((wish) => {
    if (wish !== "asked") return;
    for (const { thread, person, title } of matters.stopped(askedIn)) {
      const language = deps.language(person), line = title ? serverLine(language, "server.messengers.orderStopped", { title }) : serverLine(language, "server.messengers.orderStoppedUntitled");
      store.appendMessage(thread, { role: "bot", kind: "activity", tool: { name: `notice: ${line}`, ok: false } });
    }
  });
  deps.onOutcome(({ id, state, why }) => {
    const about = matters.ofMessage(id);
    // What was taken back, or could not leave because they asked for no more, is said by what closed it.
    if (about && !(state === "failed" && (why === "closed" || about.closed === "stopped"))) store.appendMessage(about.thread, { role: "bot", kind: "activity", tool: { name: `notice: ${serverLine(deps.language(about.person), state === "sent" ? "server.messengers.orderSent" : "server.messengers.orderLost")}`, ok: state === "sent" } });
  });
  /** The turn's origin says whose it is: an automation's goes without a card, and every other to the order. */
  function ask(turn: OrderTurn & Pick<AutomationTurn, "run">, asking: OrderAsk | OrderEnd): Promise<Told> {
    const origin = deps.originOf(turn);
    return origin?.way === "automation" && automated ? automated.ask(turn, origin, asking) : order.ask(turn, asking);
  }
  return { ...order, ask, forgotten: pending.dropContact, botGone: pending.dropBot,
    takesTemplates: (bot: string, person: string, automation: string): boolean => open(bot, person, automation).some(({ can }) => can.starts === "template"),
    /** Whether anyone's order could go out by this bot, and by a channel with templates; `person`: of whose own it is.
     * With `automation`, whether that one of theirs could. */
    lists(bot: string, person: string | null, automation?: string): boolean | "templates" {
      if (automation !== undefined && !allowed?.mandate(automation)?.writeOutside) return false;
      const ways = open(bot, person, automation);
      return ways.some(({ can }) => can.starts === "template") ? "templates" : ways.length > 0;
    },
  };
}
