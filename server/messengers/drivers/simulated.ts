// A messaging service that lives in this process, with no network: for the tests, and for trying a channel out. It can
// have the limits of any other, fail on purpose and fall.
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import { unfit } from "../abilities.ts";
import type { CallRequest, ConnectionState, DriverContext, Incoming, MessageTemplate, MessengerAbilities, MessengerConnection, MessengerDriver, Outgoing, PairingStep, RefusedBecause, RefusedSend, Sent } from "../driver.ts";

const MB = 1024 * 1024;
const SIZES = { image: 20 * MB, document: 100 * MB, audio: 20 * MB, voice: 20 * MB };
const EVERYTHING: MessengerAbilities = {
  starts: "free", replyWindowMs: null, groups: "existing", groupReads: "all", tellsNewcomers: true, choices: 10, text: { max: 4_096, style: "markdown" },
  media: { in: SIZES, out: SIZES }, signals: { read: true, typing: true }, extras: ["reactions", "polls", "contacts", "edits"],
  needsPublicAddress: false, sameIdOnRetry: true, opensBy: "start-link",
};
const RETRY_MS = 1_000;
const PART = 64 * 1024;
/** What the service remembers of what it was sent. */
const KEPT = 10_000;

type Assumed = "id" | "at" | "forwarded" | "mentioned" | "ownNumber";
type Loose<T> = T extends unknown ? Omit<T, Assumed> & Partial<Pick<T, Assumed & keyof T>> : never;
/** What someone does at the service; what is left out is a plain message of now. */
export type SimulatedNews = Loose<Incoming>;

type Answer = Exclude<Sent, { is: "sent" }>;
type Arrived = Outgoing & { sentId: string };

const SIGNATURE = "x-simulated-signature", SIGNED = /^[0-9a-f]{64}$/;
const signatureOf = (key: string | Buffer, body: Buffer) => createHmac("sha256", key).update(body).digest("hex");
const same = (one: string, other: string) => timingSafeEqual(createHash("sha256").update(one).digest(), createHash("sha256").update(other).digest());
/** The call the service makes to bring that news. */
export function signedCall(key: string | Buffer, news: readonly Incoming[]): CallRequest {
  const body = Buffer.from(JSON.stringify(news)), signature = signatureOf(key, body);
  return { method: "POST", header: (name) => (name.toLowerCase() === SIGNATURE ? signature : undefined), query: new URLSearchParams(), body };
}
const calls: NonNullable<MessengerDriver["calls"]> = {
  mayRead: ({ header }) => SIGNED.test(header(SIGNATURE) ?? ""),
  proves({ method, header, query, body }, { secret, token }) {
    if (method === "GET") return same(query.get("token") ?? "", token) ? { is: "echo", text: query.get("text") ?? "" } : null;
    return same(header(SIGNATURE) ?? "", signatureOf(secret("key"), body)) ? { is: "proven" } : null;
  },
};
const written = ({ text }: MessageTemplate, values: Readonly<Record<string, string>>) => text.replace(/\{\{(\w+)\}\}/g, (_whole, field: string) => values[field] ?? "");

const gate = () => {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { promise, open };
};
const keep = <T>(list: T[], one: T): void => { list.push(one); if (list.length > KEPT) list.shift(); };

/** The service's side of one channel. */
function createService(can: MessengerAbilities, lists: boolean) {
  const groups = new Map<string, { id: string; name?: string }>();
  const birth = randomUUID(), files = new Map<string, { bytes: Uint8Array; given: number }>(), heard = new Map<string, number>();
  const sent: Arrived[] = [], shown: { conversation: string; what: "read" | "typing" }[] = [], answers: { answer: Answer; left: boolean }[] = [];
  const people = new Map<string, { id: string; conversation: string }>(), copies = new Set<(id: string) => boolean>();
  const losses = new Set<(id: string, why: RefusedSend) => void>(), templates = new Map<string, MessageTemplate>(), templateKey = (one: { name: string; language: string }) => `${one.language}/${one.name}`;
  const connections = new Set<(state: ConnectionState) => void>(), waiting = new Set<() => void>();
  let news: { number: number; message: Incoming }[] = [], last = 0;
  let account: string | null = null, accountName: string | null = null, calledAt: string | null = null;
  let limited: { until: number | null } | null = null;
  let refusal: RefusedBecause | null = null, step: NonNullable<PairingStep> | null = null, held: ReturnType<typeof gate> | null = null;

  const wake = () => { for (const one of waiting) one(); };
  /** Until something changes here, or `signal`. */
  const change = (signal: AbortSignal) => new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => { waiting.delete(done); signal.removeEventListener("abort", done); resolve(); };
    waiting.add(done);
    signal.addEventListener("abort", done);
  });
  const on = (): ConnectionState => (limited ? { is: "on", limited } : { is: "on" });
  const say = (state: ConnectionState) => { for (const one of connections) one(state); };

  /** The groups the account is in, by what is told of them. */
  const follow = (news: Incoming) => {
    const { id, kind, name } = news.conversation, group = (at: string) => groups.set(at, { id: at, ...(name === undefined ? {} : { name }) });
    if (kind !== "group") return;
    if (news.is === "joined" && news.bot) group(id);
    else if (news.is === "left") groups.delete(id);
    else if (news.is === "moved" && groups.delete(id)) group(news.to);
  };
  const made = (what: SimulatedNews): Incoming => {
    const base = { id: randomUUID(), at: Date.now(), ...what };
    const message = (base.is === "message" ? { forwarded: false, mentioned: false, ownNumber: false, ...base } : base) as Incoming;
    heard.set(message.conversation.id, Math.max(message.at, heard.get(message.conversation.id) ?? 0));
    follow(message);
    return message;
  };
  const write = (what: SimulatedNews): string => {
    const message = made(what);
    news.push({ number: ++last, message });
    wake();
    return message.id;
  };

  return {
    /** For whoever plays the people and the service. */
    outside: {
      /** The account was in this group before anything was told of it: it is listed, and no news of it comes. */
      member(id: string, name?: string): void { groups.set(id, { id, ...(name === undefined ? {} : { name }) }); },
      /** Says the id of the news. */
      write,
      /** The same, for `signedCall` to bring in place of the connection asking for it. */
      news: made,
      approve(template: MessageTemplate): void { templates.set(templateKey(template), template); },
      /** `text` had been taken, and is not delivered after all. */
      failLater(text: string, why: RefusedSend): void { const one = sent.find((message) => message.text === text); if (one) for (const lose of losses) lose(one.id, why); },
      calledAt: () => calledAt,
      /** Someone points the account at that address by hand. */
      callAt(url: string | null): void { calledAt = url; },
      /** A file to bring by reference in a message's `media`. */
      offer(bytes: Uint8Array): string {
        const ref = randomUUID();
        files.set(ref, { bytes, given: 0 });
        return ref;
      },
      handedOver: (ref: string): number => files.get(ref)?.given ?? 0,
      sent: (): readonly Arrived[] => [...sent],
      shown: () => [...shown],
      /** `left`: whether a message in doubt did arrive. */
      answerNext(answer: Answer, { left = true }: { left?: boolean } = {}): void { answers.push({ answer, left }); },
      /** What is sent from now on arrives, and has no answer until the function returned is called. */
      hold(): () => void {
        const mine = held = gate();
        return () => { if (held === mine) held = null; mine.open(); };
      },
      fall(): void { say({ is: "down" }); },
      /** Someone has that phone, and never wrote. */
      knows(phone: string, person: { id: string; conversation: string }): void { people.set(phone, person); },
      /** The device of who got `text` could not read it: what the connection gives again, or null. */
      askAgain(text: string): Outgoing | null {
        const one = sent.find((message) => message.text === text);
        return one && [...copies].some((may) => may(one.id)) ? one : null;
      },
      /** The account may answer, but not start; null ends it. */
      limit(next: { until: number | null } | null): void { limited = next; say(on()); },
      /** Until `accept`, no connection opens. */
      refuse(why: RefusedBecause): void { refusal = why; say({ is: "refused", why }); wake(); },
      /** The next connection waits for `accept`. */
      askToPair(next: NonNullable<PairingStep>): void { step = next; },
      /** Whose account the next connections find themselves in; until then they tell of none. */
      be(id: string): void { account = id; },
      /** The name the next connections find confirmed for the account. */
      nameAs(name: string): void { accountName = name; },
      accept(): void { refusal = null; step = null; wake(); },
    },
    change,
    on,
    copies,
    losses,
    calledAt: () => calledAt,
    callAt(url: string): void { calledAt = url; },
    templates: () => [...templates.values()],
    person: (phone: string) => people.get(phone) ?? null,
    lists,
    groups: () => [...groups.values()],
    leave(id: string): boolean {
      if (!groups.has(id)) return false;
      write({ is: "left", conversation: { id, kind: "group" }, from: { id: "the-account" } });
      return true;
    },
    connections,
    account: () => account,
    accountName: () => accountName,
    refusal: () => refusal,
    step: () => step,
    /** The first news after `point`. What comes before it is stored on the other side, and forgotten here. */
    after(point: string | null): { point: string; message: Incoming } | null {
      const [from, number] = point?.split(":") ?? [], done = from === birth ? Number(number) : 0;
      news = news.filter((one) => one.number > done);
      return news[0] ? { point: `${birth}:${news[0].number}`, message: news[0].message } : null;
    },
    async take(message: Outgoing, signal: AbortSignal): Promise<Sent> {
      const wrong = unfit(message, can);
      if (wrong) return { is: "refused", why: wrong };
      const { template } = message, approved = template && templates.get(templateKey(template));
      if (template && (approved?.usable !== true || approved.fields.some((field) => !template.values[field]))) return { is: "refused", why: "template" };
      const lastHeard = heard.get(message.conversation);
      const open = lastHeard === undefined ? can.starts === "free" : can.replyWindowMs === null || Date.now() - lastHeard <= can.replyWindowMs;
      if (!open && !approved) return { is: "refused", why: "window" };
      const before = can.sameIdOnRetry && sent.find(({ id }) => id === message.id);
      if (before) return { is: "sent", id: before.sentId };
      const planned = answers.shift(), sentId = randomUUID();
      if (!planned || (planned.answer.is === "unknown" && planned.left)) keep(sent, { ...message, ...(approved ? { text: written(approved, template!.values) } : {}), sentId });
      if (planned) return planned.answer;
      const until = held?.promise;
      if (until) {
        const stopped = gate();
        signal.addEventListener("abort", stopped.open);
        try { await Promise.race([until, stopped.promise]); } finally { signal.removeEventListener("abort", stopped.open); }
        if (signal.aborted) return { is: "unknown" };
      }
      return { is: "sent", id: sentId };
    },
    show(conversation: string, what: "read" | "typing"): void { if (can.signals[what]) keep(shown, { conversation, what }); },
    file: (ref: string) => files.get(ref),
  };
}
type Service = ReturnType<typeof createService>;
export type SimulatedService = Service["outside"];

async function connect(service: Service, context: DriverContext, can: MessengerAbilities, byPhone = false): Promise<MessengerConnection> {
  const { signal, cursor } = context, stop = new AbortController();
  signal.throwIfAborted();
  const refused = () => {
    const why = service.refusal();
    if (why) { context.state({ is: "refused", why }); throw new Error("The service refused the connection."); }
  };
  context.state({ is: "connecting" });
  refused();
  const step = service.step();
  if (step) {
    context.state({ is: "pairing" });
    context.pairing(step);
    try {
      while (service.step() && !service.refusal()) { await service.change(signal); signal.throwIfAborted(); }
    } finally { context.pairing(null); }
    refused();
  }
  if (context.call) {
    const at = service.calledAt();
    if (at !== null && context.call.ours(at) !== "this") { context.state({ is: "refused", why: "in-use" }); throw new Error("Another system has the calls of this account."); }
    service.callAt(context.call.url);
  }
  const account = service.account();
  if (account !== null) context.account(account);
  const accountName = service.accountName();
  if (accountName !== null) context.accountName(accountName);

  const pause = () => new Promise<void>((resolve) => {
    const done = () => { clearTimeout(timer); stop.signal.removeEventListener("abort", done); resolve(); }, timer = setTimeout(done, RETRY_MS);
    stop.signal.addEventListener("abort", done);
  });
  const bring = async () => {
    while (!stop.signal.aborted) {
      try {
        const next = service.after(cursor.read());
        if (!next) { await service.change(stop.signal); continue; }
        await context.receive(next.message);
        cursor.write(next.point);
      } catch { if (!stop.signal.aborted) await pause(); }
    }
  };

  const sending = new Set<Promise<Sent>>(), storing = new Set<Promise<void>>();
  const lost = (id: string, why: RefusedSend) => context.notDelivered(id, why);
  const told = (state: ConnectionState) => { if (state.is !== "on") finish(); context.state(state); };
  const resends = (id: string) => context.mayResend(id);
  const finish = () => { service.connections.delete(told); service.copies.delete(resends); service.losses.delete(lost); signal.removeEventListener("abort", finish); stop.abort(); };
  service.connections.add(told);
  service.copies.add(resends);
  service.losses.add(lost);
  signal.addEventListener("abort", finish);
  context.state(service.on());
  const bringing = bring();

  return {
    async send(message) {
      if (stop.signal.aborted) return { is: "later", afterMs: RETRY_MS };
      const one = service.take(message, stop.signal);
      sending.add(one);
      try { return await one; } finally { sending.delete(one); }
    },
    ...(byPhone
      ? { byPhone: (phone: string) => ({ id: phone, conversation: phone }) }
      : { async find(phone: string) { stop.signal.throwIfAborted(); return service.person(phone); } }),
    ...(can.needsPublicAddress ? {
      async called(body: Buffer) {
        stop.signal.throwIfAborted();
        const one = (async () => { for (const message of JSON.parse(body.toString("utf8")) as Incoming[]) await context.receive(message); })();
        storing.add(one);
        try { await one; } finally { storing.delete(one); }
      },
    } : {}),
    ...(can.starts === "template" ? { async templates() { stop.signal.throwIfAborted(); return service.templates(); } } : {}),
    async show(conversation, what) { if (!stop.signal.aborted) service.show(conversation, what); },
    async media(ref, to) {
      const file = service.file(ref);
      if (!file) throw new Error("The service no longer has this file.");
      for (let at = 0; at < file.bytes.length; at += PART) {
        stop.signal.throwIfAborted();
        const part = file.bytes.subarray(at, at + PART);
        file.given += part.length;
        await to.write(part);
      }
    },
    ...(can.groups === "none" ? {} : { leave: async (group: string) => !stop.signal.aborted && service.leave(group) }),
    ...(can.groups === "none" || !service.lists ? {} : { async groups() { stop.signal.throwIfAborted(); return service.groups(); } }),
    async close() {
      finish();
      await Promise.allSettled([bringing, ...sending, ...storing]);
    },
  };
}

export interface SimulatedDriver extends MessengerDriver {
  /** The other side of a channel, by its id. */
  service(channel: string): SimulatedService;
}

/** `lists`: whether it tells which groups the account is in. `address`: what each connection finds out of its own account as it opens; until then `link` knows none. */
export function createSimulated({ can = EVERYTHING, space = "simulated", address, lists = true, byPhone = false }: { can?: MessengerAbilities; space?: string; address?: string; lists?: boolean; /** As a service that writes to a phone and does not tell who has one. */ byPhone?: boolean } = {}): SimulatedDriver {
  const services = new Map<string, Service>();
  const serviceOf = (channel: string): Service => {
    let own = services.get(channel);
    if (!own) services.set(channel, own = createService(can, lists));
    return own;
  };
  return {
    kind: "simulated", can, identitySpace: () => space,
    ...(can.needsPublicAddress ? { calls, setup: [{ name: "key", secret: true, optional: true }] } : { setup: [] }),
    link(channel, text) {
      const at = address === undefined ? `https://simulated.invalid/${encodeURIComponent(channel.id)}` : channel.address;
      return at === undefined ? null : `${at}?${new URLSearchParams({ [can.opensBy === "start-link" ? "start" : "text"]: text })}`;
    },
    async open(context) {
      const connection = await connect(serviceOf(context.channel.id), context, can, byPhone);
      if (address !== undefined) context.address(address);
      return connection;
    },
    service: (channel) => serviceOf(channel).outside,
  };
}

export const simulated = createSimulated();
