// The connection to WhatsApp by a paired phone, as the core sees it. The library runs in a thread of its own
// (whatsapp-qr-line.ts); here are the account, the state and what goes on from the journal.
import { MESSENGER_KIND } from "../../../shared/messengers.ts";
import type { ConnectionState, DriverContext, Incoming, MediaLimits, MessengerAbilities, MessengerConnection, MessengerDriver, RefusedBecause, SetupField } from "../driver.ts";
import { createIncomingFiles } from "./whatsapp-qr-files.ts";
import { createGroupKeys } from "./whatsapp-qr-group-keys.ts";
import { createJournal } from "./whatsapp-qr-journal.ts";
import { PACE } from "./whatsapp-qr-pace.ts";
import { openLink, type LineSays, type Link, type LinkOptions } from "./whatsapp-qr-link.ts";
import { isGroupAddress, readNews, type Entry } from "./whatsapp-qr-news.ts";
import { createSending, type Sending } from "./whatsapp-qr-send.ts";
import { createUnopened } from "./whatsapp-qr-unopened.ts";

const KIND = MESSENGER_KIND.whatsappQr;
const limit = (name: string, usual: number, least: number, looser: "under" | "over"): SetupField => ({ name, secret: false, optional: true, limit: { usual, least, looser } });
const LIMITS = [limit("waitSeconds", PACE.gapMs[0] / 1000, 0, "under"), limit("perHour", PACE.perHour, 1, "over"), limit("newPerDay", PACE.newPerDay, 0, "over"), limit("warmDays", PACE.warmDays, 1, "under")];
const FILE = 16e6, DOCUMENT = 100e6;
const MEDIA: MediaLimits = { image: FILE, audio: FILE, voice: FILE, document: DOCUMENT };
const can: MessengerAbilities = {
  starts: "free", replyWindowMs: null, groups: "existing", groupReads: "all", tellsNewcomers: true, choices: 0, text: { max: 65_536, style: "messenger" },
  media: { in: MEDIA, out: MEDIA }, soundAlone: true, signals: { read: true, typing: true }, extras: ["edits"], needsPublicAddress: false, sameIdOnRetry: true, opensBy: "text-link", service: "whatsapp",
};

/** The closings nothing but a person mends. After any other the session is as good as it was. */
const REFUSED: Readonly<Record<number, RefusedBecause>> = { 401: "signed-out", 403: "banned", 411: "signed-out", 440: "in-use" };

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { [resolve, reject] = [done, fail]; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

/** Only the tests pass another thread, another time for a message to open, or a faster hand at typing. */
/** Security: a group may stop being let in with nothing said to the connection, as when who answers for it may no longer.
 * Its keys leave the disk within this. */
const SETTLE_MS = 60_000;

/** `groups`: takes part in those the account is in. */
export function createWhatsAppQr({ thread, unopenedMs, speed, settleMs = SETTLE_MS, groups: takesPart = true }: Pick<LinkOptions, "thread"> & { unopenedMs?: number; speed?: number; settleMs?: number; groups?: boolean } = {}): MessengerDriver {
  const abilities: MessengerAbilities = takesPart ? can : { ...can, groups: "none" };
  /** The accounts open in this server, each by one channel. */
  const accounts = new Set<string>();

  async function open(context: DriverContext): Promise<MessengerConnection> {
    const { signal, session } = context;
    signal.throwIfAborted();
    context.state({ is: "connecting" });
    const opened = deferred<void>(), known = deferred<string>();
    let account: string | null = null, stuck = false, on = false, ending: Promise<void> | undefined, sending: Sending | null = null;

    const keys = createGroupKeys({ session, account: () => account, keeps: (conversation) => context.keeps?.(conversation) ?? false, closing: () => ending !== undefined });
    function settle(): void {
      // Left as it is, the next write or the next opening sees to it.
      try { keys.settle(); } catch { console.warn(`channels: the keys of a group could not be settled (${context.channel.id})`); }
    }
    const settling = setInterval(settle, settleMs).unref();
    /** What was said of groups, in order: a message waits for it. */
    let told: Promise<void> = Promise.resolve();
    const journal = createJournal({
      session, keeps: (conversation) => !conversation.endsWith("@g.us") || (context.keeps?.(conversation) ?? false), stuck: () => { stuck = true; void finish({ is: "down" }); },
      async deliver(value) {
        const news = readNews(JSON.parse(value.toString()), await known.promise);
        if (news.is === "unreadable") console.warn(`channels: a message of WhatsApp could not be read (${context.channel.id}): ${news.type}`);
        if (news.is !== "news") return;
        const { message } = news;
        await told;
        await context.receive(message);
        if (message.is === "message" && !message.ownNumber && !message.id.startsWith("unopened/")) heard(message, value);
      },
    });

    const files = createIncomingFiles((one) => link.order(one));
    const unopened = createUnopened({ session, journal, ...(unopenedMs === undefined ? {} : { waitMs: unopenedMs }) });
    /** The groups the core was told of. */
    const groups = new Set<string>();
    let news = 0;
    type Room = Extract<LineSays, { say: "room" }> | { say: "room"; id: string; what: "seen" };
    function tellGroup(room: Room): void {
      const { id, what } = room;
      if ((what === "seen" && groups.has(id)) || !isGroupAddress(id)) return;
      if (what === "left") groups.delete(id); else groups.add(id);
      told = told.then(async () => {
        try {
          const me = await known.promise, by = "by" in room ? /^(\d+)(?::\d+)?@/.exec(room.by ?? "")?.[1] : undefined, name = "name" in room ? room.name : undefined;
          const envelope = { id: `room/${Date.now()}/${++news}`, at: Date.now(), conversation: { id: `${me}/${id}`, kind: "group" as const, ...(name ? { name } : {}) }, from: { id: by ?? me } };
          await context.receive(what === "left" ? { ...envelope, is: "left" } : what === "state" ? { ...envelope, is: "group", reads: "all", writes: ("writes" in room && room.writes) !== false } : { ...envelope, is: "joined", bot: true });
          settle();
        } catch {
          // Said again when something is next written there.
          if (what !== "left") groups.delete(id);
        }
      });
    }
    /** After what was said of the group itself. Not kept: the core drops those of a group it does not know. */
    function tellEntries(id: string, entries: Entry[]): void {
      told = told.then(async () => {
        const me = await known.promise;
        for (const entry of entries) await context.receive({ is: "joined", bot: false, conversation: { id: `${me}/${id}`, kind: "group" }, ...entry });
      }).catch(() => { console.warn(`channels: who came into a group could not be told (${context.channel.id})`); });
    }
    /** What was asked of the thread and has no answer yet. */
    const asked = new Map<number, (value: Extract<LineSays, { say: "asked" }>["value"]) => void>();
    let asks = 0;
    const ask = (order: { do: "groups" } | { do: "leave-group"; id: string } | { do: "find"; phone: string }) => new Promise<Extract<LineSays, { say: "asked" }>["value"]>((done) => {
      if (ending) return done(order.do === "groups" ? null : false);
      asked.set(++asks, done);
      link.order({ ...order, ask: asks });
    });

    function heard({ id, conversation }: Incoming, value: Buffer): void {
      // Not noted, it is only not told as read.
      try { sending?.heard(conversation.id, id, (JSON.parse(value.toString()) as { key: { remoteJid: string } }).key.remoteJid); }
      catch { console.warn(`channels: who wrote could not be noted (${context.channel.id})`); }
    }
    const now = (): ConnectionState => { const limited = sending?.limit(); return { is: "on", ...(limited ? { limited } : {}) }; };

    /** Ends the thread, and says `last` once nothing of this opening is under way. */
    function finish(last: ConnectionState | null): Promise<void> {
      return ending ??= (async () => {
        signal.removeEventListener("abort", abort);
        clearInterval(settling);
        unopened.close();
        // Security: at once, so that what the thread has asked for and is not done never is.
        await (last ? link.kill() : link.close());
        sending?.close();
        files.close();
        for (const done of asked.values()) done(null);
        asked.clear();
        const over = last?.is === "refused" && (last.why === "signed-out" || last.why === "banned");
        // The session goes with it, and nobody would send again what was opened.
        if (over && account !== null) await journal.empty();
        known.reject(new Error("This connection is over."));
        await journal.close();
        if (account !== null) accounts.delete(account);
        opened.reject(new Error("WhatsApp did not open."));
        // Nobody waits for this, so an error here would end the server.
        try { if (last) context.state(over && stuck ? { is: "down" } : last); }
        catch (error) { console.warn(`channels: how a connection ended could not be told (${context.channel.id}): ${error instanceof Error ? error.name : typeof error}`); }
      })();
    }
    const abort = () => { void finish(null); };

    /** Said by the thread before it writes a session it has just paired: refused here, there is none, and the phone is
     * not told yes. */
    function owned(lid: string, phone: string): void {
      if (account === lid) return;
      if (accounts.has(lid)) { void finish({ is: "refused", why: "in-use" }); return; }
      let notebook: ReturnType<DriverContext["account"]>;
      try { notebook = context.account(lid); } catch { void finish({ is: "refused", why: "signed-out" }); return; }
      accounts.add(account = lid);
      sending = createSending({
        session: keys.session, account: lid, notebook, settings: context.channel.settings, can: abilities, mayResend: context.mayResend,
        order: (one) => link.order(one), limited: () => { if (on && !ending) context.state(now()); },
      }, speed);
      context.address(phone);
      context.secrets.clear();
      context.pairing(null);
      known.resolve(lid);
      settle();
    }
    function said(what: Exclude<LineSays, { say: "over" }>): void {
      if (what.say === "log") {
        if (what.level === "error" && what.code) console.warn(`channels: the WhatsApp library failed (${context.channel.id}): ${what.code}`);
      } else if (what.say === "sent" || what.say === "limits" || what.say === "want") sending?.said(what);
      else if (what.say === "part" || what.say === "file") files.said(what);
      else if (what.say === "account") owned(what.lid, what.phone);
      else if (what.say === "group") tellGroup({ say: "room", id: what.id, what: "seen" });
      else if (what.say === "room") tellGroup(what);
      else if (what.say === "entered") tellEntries(what.id, what.entries);
      else if (what.say === "asked") { asked.get(what.ask)?.(what.value); asked.delete(what.ask); }
      else if (what.say === "unopened") {
        // Not kept, it is only that nobody is told.
        try { unopened.add(what.conversation, what.value); } catch { console.warn(`channels: a message that did not open could not be noted (${context.channel.id})`); }
      } else if (what.say === "pairing") {
        // Asked again, WhatsApp would refuse for longer: the phone is typed anew by whoever wants another code.
        if (what.show === "refused") context.secrets.clear();
        else {
          context.state({ is: "pairing" });
          context.pairing({ show: what.show, value: what.value, until: what.until });
        }
      } else if (what.say === "left") {
        // Said only to who asked it to leave (signOut).
      } else if (what.is === "open") {
        on = true;
        context.state(now());
        opened.resolve();
      } else if (what.is === "unpaired") {
        context.secrets.clear();
        void finish({ is: "refused", why: "unpaired" });
      } else {
        const why = what.status === null ? undefined : REFUSED[what.status];
        void finish(why ? { is: "refused", why } : { is: "down" });
      }
    }

    const phone = context.secrets.read("phone")?.toString("utf8").replace(/\D/g, "") ?? "";
    void journal.empty();
    unopened.resume();
    const link: Link = openLink({
      session: keys.session, journal: unopened, said, sending: { keep: (...given) => sending!.keep(...given), copy: (...given) => sending?.copy(...given) ?? null },
      ...(/^\d{7,15}$/.test(phone) ? { phone } : {}), ...(thread ? { thread } : {}) });
    signal.addEventListener("abort", abort);
    void link.ended.then(() => finish({ is: "down" }));
    await opened.promise;

    return {
      send: sending!.send,
      show: sending!.show,
      media: files.media,
      regroup: settle,
      ...(takesPart ? {
        async leave(conversation: string) {
          const [me, id] = conversation.split("/");
          const left = me === account && isGroupAddress(id) && await ask({ do: "leave-group", id }) === true;
          if (left) groups.delete(id!);
          return left;
        },
        async groups() {
          const found = await ask({ do: "groups" });
          if (!Array.isArray(found)) throw new Error("WhatsApp did not say which groups it is in.");
          return found.map(({ id, name }) => ({ id: `${account}/${id}`, ...(name ? { name } : {}) }));
        },
      } : {}),
      // Security: the phone goes to the thread and to WhatsApp, and is written down nowhere.
      async find(phone) {
        const counted = ending ? null : sending!.seek();
        if (!counted) throw new Error("WhatsApp cannot be asked now.");
        const found = await ask({ do: "find", phone: phone.replace(/\D/g, "") });
        if (!Array.isArray(found)) throw new Error("WhatsApp did not say who has that phone.");
        const lid = found[0]?.id;
        if (lid === undefined) return null;
        const conversation = `${account}/${lid}`;
        counted.found(conversation);
        return { id: lid, conversation };
      },
      close: () => finish(null),
    };
  }

  async function signOut({ reason, session, signal }: Parameters<NonNullable<MessengerDriver["signOut"]>>[0]): Promise<boolean> {
    // Turned off, it is still paired: turned on again, nobody has to read a code.
    if (reason === "disabled") return true;
    let left = false;
    const link = openLink({
      session, leave: true, ...(thread ? { thread } : {}), sending: { keep() {}, copy: () => null }, said: ({ say }) => { left ||= say === "left"; },
      journal: { entry() { throw new Error("A device that leaves takes no message in."); } },
    }), stop = () => { void link.kill(); };
    if (signal.aborted) stop(); else signal.addEventListener("abort", stop, { once: true });
    await link.ended;
    signal.removeEventListener("abort", stop);
    return left;
  }

  return {
    kind: KIND,
    can: abilities,
    setup: [{ name: "phone", secret: true, optional: true, forgotten: true }, ...LIMITS], risky: true,
    // Security: whether one id is the same person to two numbers is not documented, so no link counts on it.
    identitySpace: ({ id }) => `${KIND}/${id}`,
    link: ({ address }, text) => (address ? `https://wa.me/${address}?text=${encodeURIComponent(text)}` : null),
    open,
    signOut,
  };
}
