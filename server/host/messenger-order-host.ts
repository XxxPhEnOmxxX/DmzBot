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
import { permits, ruleOf } from "../messengers/start-rule.ts";
import { neverStarted, type StartLimits, type Starts } from "../messengers/starts.ts";
import { createWho } from "../messengers/who.ts";
import { openSender } from "../messengers/sender.ts";
import { serverLine } from "../server-lines.ts";
import { createMessengerOrder, type MessengerOrderDeps, type OrderedStart } from "./messenger-order.ts";
import { createRecipients } from "./messenger-recipient.ts";

export interface OrderHostDeps extends Pick<MessengerOrderDeps, "originOf" | "readOf" | "personOf" | "language" | "toUser" | "introductionNeeded" | "templatesOn"> {
  store: MessengerOrderDeps["store"];
  db: Pick<MessengerDb, "db" | "seal" | "open" | "refOf">;
  messengers: { channels(): readonly MessengerChannel[]; linkFor: Messengers["linkFor"] };
  service(channel: string): { space: string; can: MessengerAbilities };
  findIn(channel: string): Finder | null;
  blocks: Blocks;
  limits: StartLimits;
  start: Starts["start"];
  introduce: Introduce;
  onOutcome: Outbox["onOutcome"];
  cancel: Outbox["cancel"];
  personAt(channel: string, space: string, ref: string): string | null;
  taken(channel: string, bot: string, contact: string): boolean;
  /** The id of who has this key; null: they are not active any more. */
  idOf(key: string): string | null;
  /** Whether they may use the bot, and whether they edit or operate it. */
  uses(key: string, bot: string): boolean;
  keeps(key: string, bot: string): boolean;
}

export function createOrderHost(deps: OrderHostDeps) {
  const { db, messengers, service, store } = deps, matters = createMatters(db, deps.cancel);
  const recipients = createRecipients({
    store: db, blocks: deps.blocks, limits: deps.limits, taken: deps.taken, personOf: deps.personAt, spaceOf: (channel) => service(channel).space, who: createWho({ store: db, spaceOf: (channel) => service(channel).space, personOf: deps.personAt }),
    findIn: deps.findIn,
  });
  /** The links that let this person's order go out; with nobody, those that would let someone's. */
  function open(bot: string, person: string | null) {
    const id = person === null ? null : deps.idOf(person);
    if (person !== null && (id === null || !deps.uses(person, bot))) return [];
    return messengers.channels().flatMap((channel) => {
      const link = channel.on ? messengers.linkFor(channel.id, bot, id ?? undefined) : null;
      if (!link?.permissions.includes("write-contact")) return [];
      const { can } = service(channel.id), rule = ruleOf(link);
      if (permissionGaps(can)["write-contact"] || !(person === null ? rule.ways.includes("order") : permits(rule, { way: "order", person }, (one) => deps.keeps(one, bot)))) return [];
      return [{ channel, link, rule, can }];
    });
  }

  function start({ conversation, bot, origin, text, matter: title, thread, open: known, relation, template, notBefore, sends, again }: OrderedStart): ReturnType<MessengerOrderDeps["start"]> {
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
    const digits = phone?.replace(/\D/g, "");
    const row = digits && db.db.prepare("SELECT k.id, k.sealed FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.channel = ? AND v.kind = 'direct' AND (v.owner IS NULL OR v.owner = ?)").all(channel, bot)
      .find((one) => openSender(db, "contact", String(one.id), one.sealed as Uint8Array)?.phone?.replace(/\D/g, "") === digits);
    return row ? String(row.id) : null;
  }

  const order = createMessengerOrder({
    ...deps, start, named: recipients.named,
    introduce: ({ conversation, channel, phone, ...asked }) => deps.introduce({ ...asked, channel, contact: contactOf(conversation, channel, asked.bot, phone) }),
    owesStop: (conversation) => neverStarted(db.db, String(contactOf(conversation, "", ""))),
    ways: (bot, person) => open(bot, person).map(({ channel, can }) => ({ channel: channel.id, name: channel.name, finds: can.starts !== "never" && deps.findIn(channel.id) !== null, templates: can.starts === "template" })),
    openMatter: ({ matter, ...asked }) => matters.find({ ...asked, title: matter }),
    mine: (bot, person, title) => matters.theirs(bot, person, title).map(({ id, conversation }) => {
      const row = db.db.prepare("SELECT k.id, k.sealed FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(conversation);
      return { id, name: (row && openSender(db, "contact", String(row.id), row.sealed as Uint8Array)?.name) || "?" };
    }),
    end: (id) => { matters.close(id, "asked"); },
    async reach({ channel, bot, by, ...asked }) {
      const way = open(bot, by).find((one) => one.channel.id === channel);
      return way ? await recipients.reach({ ...asked, channel, bot, by, link: way.link.id, perDay: way.rule.perDay }) : { is: "no", why: "unreachable" };
    },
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
  return { ...order, /** Whether anyone's order could go out by this bot, and by a channel with templates; `person`: of whose own it is. */
    lists(bot: string, person: string | null): boolean | "templates" {
      const ways = open(bot, person);
      return ways.some(({ can }) => can.starts === "template") ? "templates" : ways.length > 0;
    },
  };
}
