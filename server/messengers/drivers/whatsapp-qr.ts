// The connection to WhatsApp by a paired phone, as the core sees it. The library runs in a thread of its own
// (whatsapp-qr-line.ts); here are the account, the state and what goes on from the journal.
import type { ConnectionState, DriverContext, MediaLimits, MessengerConnection, MessengerDriver, RefusedBecause } from "../driver.ts";
import { createJournal } from "./whatsapp-qr-journal.ts";
import { openLink, type LineSays, type Link, type LinkOptions } from "./whatsapp-qr-link.ts";
import { readNews } from "./whatsapp-qr-news.ts";
import { createUnopened } from "./whatsapp-qr-unopened.ts";

const KIND = "whatsapp-qr";
const FILE = 16e6, DOCUMENT = 100e6;
const MEDIA: MediaLimits = { image: FILE, audio: FILE, voice: FILE, document: DOCUMENT };
const LATER_MS = 60_000;

/** The closings nothing but a person mends. After any other the session is as good as it was. */
const REFUSED: Readonly<Record<number, RefusedBecause>> = { 401: "signed-out", 403: "banned", 411: "signed-out", 440: "in-use" };

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { [resolve, reject] = [done, fail]; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

/** Only the tests pass another thread, or another time for a message to open. */
export function createWhatsAppQr({ thread, unopenedMs }: Pick<LinkOptions, "thread"> & { unopenedMs?: number } = {}): MessengerDriver {
  /** The accounts open in this server, each by one channel. */
  const accounts = new Set<string>();

  async function open(context: DriverContext): Promise<MessengerConnection> {
    const { signal, session } = context;
    signal.throwIfAborted();
    context.state({ is: "connecting" });
    const opened = deferred<void>(), known = deferred<string>();
    let account: string | null = null, stuck = false, ending: Promise<void> | undefined;

    const journal = createJournal({
      session, stuck: () => { stuck = true; void finish({ is: "down" }); },
      async deliver(value) {
        const news = readNews(JSON.parse(value.toString()), await known.promise);
        if (news.is === "unreadable") console.warn(`channels: a message of WhatsApp could not be read (${context.channel.id}): ${news.type}`);
        if (news.is === "news") await context.receive(news.message);
      },
    });

    const unopened = createUnopened({ session, journal, ...(unopenedMs === undefined ? {} : { waitMs: unopenedMs }) });
    /** The groups the core was told of. */
    const groups = new Set<string>();
    async function inGroup(id: string): Promise<void> {
      if (groups.has(id)) return;
      groups.add(id);
      try {
        const me = await known.promise;
        await context.receive({ is: "joined", bot: true, id: "here", at: Date.now(), conversation: { id: `${me}/${id}`, kind: "group" }, from: { id: me } });
      } catch { groups.delete(id); }
    }

    /** Ends the thread, and says `last` once nothing of this opening is under way. */
    function finish(last: ConnectionState | null): Promise<void> {
      return ending ??= (async () => {
        signal.removeEventListener("abort", abort);
        unopened.close();
        // Security: at once, so that what the thread has asked for and is not done never is.
        await (last ? link.kill() : link.close());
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
      try { context.account(lid); } catch { void finish({ is: "refused", why: "signed-out" }); return; }
      accounts.add(account = lid);
      context.address(phone);
      context.secrets.clear();
      context.pairing(null);
      known.resolve(lid);
    }
    function said(what: Exclude<LineSays, { say: "over" }>): void {
      if (what.say === "log") {
        if (what.level === "error" && what.code) console.warn(`channels: the WhatsApp library failed (${context.channel.id}): ${what.code}`);
      } else if (what.say === "account") owned(what.lid, what.phone);
      else if (what.say === "group") void inGroup(what.id);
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
      } else if (what.is === "open") {
        context.state({ is: "on" });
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
    const link: Link = openLink({ session, journal: unopened, said, ...(/^\d{7,15}$/.test(phone) ? { phone } : {}), ...(thread ? { thread } : {}) });
    signal.addEventListener("abort", abort);
    void link.ended.then(() => finish({ is: "down" }));
    await opened.promise;

    return {
      // Sending and files are P6 and P7 of 2026-12-27-95; until P9 no server has this connection.
      async send() { return { is: "later", afterMs: LATER_MS }; },
      async show() {},
      async media() { throw new Error("This connection does not bring files yet."); },
      close: () => finish(null),
    };
  }

  return {
    kind: KIND,
    can: {
      starts: "free", replyWindowMs: null, groups: "existing", groupReads: "all", choices: 0, text: { max: 65_536, style: "messenger" },
      media: { in: MEDIA, out: MEDIA }, signals: { read: true, typing: true }, extras: ["edits"], needsPublicAddress: false, sameIdOnRetry: true, opensBy: "text-link",
    },
    setup: [{ name: "phone", secret: true, optional: true }, ...["waitSeconds", "perHour", "newPerDay", "warmDays"].map((name) => ({ name, secret: false, optional: true as const }))],
    // Security: whether one id is the same person to two numbers is not documented, so no link counts on it.
    identitySpace: ({ id }) => `${KIND}/${id}`,
    link: ({ address }, text) => (address ? `https://wa.me/${address}?text=${encodeURIComponent(text)}` : null),
    open,
  };
}
