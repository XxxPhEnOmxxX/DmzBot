// Opens each channel's connection, keeps one at a time, opens it again when it falls, and says when someone has to look
// (spec, section 3). What is wanted on is in identity.db; how it is doing is here.
import { createAccounts } from "./accounts.ts";
import type { MessengerDb } from "./db.ts";
import type { ConnectionState, DriverContext, Incoming, MessengerConnection, MessengerDriver, MessengerRef, PairingStep, RefusedBecause, RefusedSend } from "./driver.ts";
import { createPairing } from "./pairing.ts";
import { createVault, secretFields } from "./secrets.ts";

const FIRST_WAIT_MS = 1_000, LONGEST_WAIT_MS = 5 * 60_000;
/** On for this long, the next fall is a new one, and waits from the start. */
const STEADY_MS = 60_000;
const OUT_MS = 10 * 60_000;
/** How often what is past its time is deleted, for a channel too quiet to do it by itself. */
const SWEEP_MS = 60 * 60_000;
/** How long whoever turns off or removes a channel waits for it to sign out of the service. */
const LEAVE_MS = 10_000;

/** Why someone has to look at a channel: out for ten minutes, limited, owing the service, or turned away by the service. Not because nobody
 * paired it: whoever asked for that has it on the screen. */
export type Outage = "down" | "limited" | "unpaid" | Exclude<RefusedBecause, "unpaired">;
type Channel = MessengerRef & { on: boolean };

export interface SupervisorDeps {
  store: MessengerDb;
  channels: { channel(id: string): Channel | null; channels(): Channel[]; mayManage(person: string, id: string): boolean };
  driverOf(kind: string): MessengerDriver | null;
  /** Resolves once the message is stored. `missed`: it was written before the channel came on, so it waited. */
  receive(channel: string, message: Incoming, how: { missed: boolean }): Promise<void>;
  /** Whether what was sent by that id may be given again (gate.ts). */
  mayResend(channel: string, id: string): boolean;
  /** Whether what is written in that group may be kept before it is received (intake.ts). */
  keeps?(channel: string, conversation: string): boolean;
  /** Where the service calls the channel; null while there is nowhere it could (calls.ts). */
  callAt(channel: string): DriverContext["call"] | null;
  /** The service took what was sent by that id, and says now that it did not get there. */
  notDelivered(channel: string, id: string, why: RefusedSend): void;
  changed?(channel: string, state: ConnectionState): void;
  /** Once for each outage since the server started. */
  out(channel: string, why: Outage): void;
  /** The channel is on again, or nobody wants it on. */
  over(channel: string): void;
  /** A connection that `by` asked for is on. */
  connected(channel: string, by: string): void;
  /** `by` made the channel be of another account. When it throws, the account does not change. */
  accountChanged(channel: string, by: string): void;
  /** The service banned the account and its session was deleted. When it throws, the session stays until the next start. */
  bannedSessionEnded(channel: string): void;
}

const REFUSALS = {
  missing: [404, "there is no such channel"],
  off: [409, "the channel is turned off"],
  kind: [400, "there is no such kind of channel"],
  stopping: [503, "the server is stopping"],
} as const satisfies Record<string, readonly [number, string]>;

export class ConnectError extends Error {
  readonly code: keyof typeof REFUSALS;
  readonly status: number;
  constructor(code: keyof typeof REFUSALS) {
    super(REFUSALS[code][1]);
    this.name = "ConnectError";
    this.code = code;
    this.status = REFUSALS[code][0];
  }
}

/** After these the session opens nothing more. A banned account may be let back, but pairs again: its channel must be free
 * to take another number, and a session kept would be opened in place of asking for one. */
const SESSION_OVER: ReadonlySet<RefusedBecause> = new Set(["signed-out", "unpaired", "banned"]);

/** One opening of a connection. `over`: what it says no longer counts. `closed`: it reaches nothing of the channel's. */
interface Attempt { stop: AbortController; opening: Promise<MessengerConnection | null>; connection: MessengerConnection | null; onAt: number | null; limited?: Extract<ConnectionState, { is: "on" }>["limited"]; over: boolean; closed: boolean }
interface Line {
  id: string;
  /** As it was last seen, also once it is gone. */
  channel?: Channel;
  /** It is signing out of the service. */
  leaving?: AbortController | undefined;
  state: ConnectionState;
  attempt: Attempt | null;
  falls: number;
  /** As the connection of the last opening said it (`DriverContext.accountName`). */
  accountName?: string;
  /** Who asked for it, when it was not on since: its pairing is not an outage, and may be of another account. */
  asked: string | null;
  /** The last notice given, until it is over. */
  told?: Outage | undefined;
  retry?: NodeJS.Timeout | undefined;
  clock?: NodeJS.Timeout | undefined;
  /** What is done to a channel's connection is done one thing at a time. */
  work: Promise<void>;
}

/** A name the service says, fit to be put on a screen. */
const oneLine = (value: string): string => [...value.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim()].slice(0, 100).join("");

/** Security: only the kind of an error is logged, since its text may quote an address that carries the credential. */
const warn = (what: string, id: string, error: unknown) => console.warn(`channels: ${what} (${id}): ${error instanceof Error ? error.name : typeof error}`);

export function createSupervisor(deps: SupervisorDeps) {
  const vault = createVault(deps.store), accounts = createAccounts(deps.store), pairing = createPairing(deps.channels.mayManage), lines = new Map<string, Line>();
  let stopping = false, sweeping: NodeJS.Timeout | undefined;

  const lineOf = (id: string): Line => {
    let line = lines.get(id);
    if (!line) lines.set(id, line = { id, state: { is: "off" }, attempt: null, falls: 0, asked: null, work: Promise.resolve() });
    return line;
  };
  const tell = (id: string, listener: () => void) => { try { listener(); } catch (error) { warn("a change was not heard", id, error); } };
  const run = (line: Line, job: () => Promise<void> | void): Promise<void> => (line.work = line.work.then(job).catch((error: unknown) => warn("the connection could not be changed", line.id, error)));

  function enter(line: Line, state: ConnectionState): void {
    line.state = state;
    if (state.is !== "pairing") pairing.give(line.id, null);
    tell(line.id, () => deps.changed?.(line.id, state));
  }
  const out = (line: Line, why: Outage) => { line.told = why; tell(line.id, () => deps.out(line.id, why)); };
  const over = (line: Line) => { line.told = undefined; tell(line.id, () => deps.over(line.id)); };
  /** On, as far as its last word goes. */
  function live(line: Line, limited: Attempt["limited"]): void {
    enter(line, limited ? { is: "on", limited } : { is: "on" });
    const why = limited?.why === "payment" ? "unpaid" : "limited";
    if (!limited) over(line); else if (line.told !== why) out(line, why);
  }
  const stopClock = (line: Line) => { clearTimeout(line.clock); line.clock = undefined; };
  function startClock(line: Line): void {
    if (stopping) return;
    line.clock ??= setTimeout(() => tell(line.id, () => {
      if (deps.channels.channel(line.id)?.on) out(line, "down");
    }), OUT_MS).unref();
  }
  const quiet = (line: Line) => { clearTimeout(line.retry); stopClock(line); };

  /** Nothing of the channel is open once it resolves. */
  async function end(line: Line): Promise<void> {
    const attempt = line.attempt;
    if (!attempt) return;
    attempt.over = true;
    attempt.stop.abort();
    try { await (await attempt.opening)?.close(); } catch (error) { warn("a connection did not close well", line.id, error); }
    attempt.closed = true;
    line.attempt = null;
  }

  /** Whether what the service keeps of this server is gone from there, as far as the reason asks. */
  async function signOut(line: Line, reason: "removed" | "disabled"): Promise<boolean> {
    const { channel } = line, driver = channel && deps.driverOf(channel.kind);
    if (!channel || !driver?.signOut || !vault.holds(line.id)) return true;
    if (stopping) return false;
    const leaving = line.leaving = new AbortController(), { signal } = leaving, late = setTimeout(() => leaving.abort(), LEAVE_MS);
    const secrets = vault.secretsOf(line.id), session = vault.sessionOf(line.id), address = vault.addressOf(line.id).read();
    // What this server left at the service is told from another system's by the address it is called at.
    const call = driver.can.needsPublicAddress ? deps.callAt(line.id) : null;
    let over = false;
    // Security: once given up, it must not write over what the channel holds by then.
    const open = <A extends unknown[], T>(use: (...args: A) => T) => (...args: A): T => {
      if (over) throw new Error("This channel is closed.");
      return use(...args);
    };
    try {
      return await Promise.race([
        driver.signOut({
          reason, signal, ...(call ? { call } : {}), channel: { id: line.id, kind: channel.kind, settings: channel.settings, ...(address === null ? {} : { address }) },
          secrets: { read: open(secrets.read), write: open(secrets.write), clear: open(secrets.clear) },
          session: { read: open(session.read), names: open(session.names), commit: open(session.commit) },
        }),
        new Promise<boolean>((done) => { signal.addEventListener("abort", () => done(false), { once: true }); }),
      ]);
    } catch (error) {
      warn("a channel did not sign out", line.id, error);
      return false;
    } finally {
      over = true;
      clearTimeout(late);
      line.leaving = undefined;
    }
  }

  function rest(line: Line): void {
    quiet(line);
    line.falls = 0;
    line.asked = null;
    delete line.accountName;
    enter(line, { is: "off" });
    over(line);
  }

  function fell(line: Line): void {
    const attempt = line.attempt;
    if (attempt) attempt.over = true;
    if (attempt?.onAt != null && Date.now() - attempt.onAt >= STEADY_MS) line.falls = 0;
    const wait = Math.min(FIRST_WAIT_MS * 2 ** line.falls, LONGEST_WAIT_MS);
    line.falls++;
    enter(line, { is: "down" });
    startClock(line);
    void run(line, async () => {
      if (line.attempt !== attempt) return;
      await end(line);
      if (!stopping) line.retry = setTimeout(() => void run(line, () => begin(line)), wait).unref();
    });
  }

  /** What was typed to connect the channel stays. */
  function endSession(id: string, why: RefusedBecause, driver: MessengerDriver): void {
    if (SESSION_OVER.has(why)) vault.endSession(id, driver.setup.map(({ name }) => name), () => { if (why === "banned") deps.bannedSessionEnded(id); });
  }

  function refused(line: Line, attempt: Attempt, why: RefusedBecause, driver: MessengerDriver): void {
    attempt.over = true;
    vault.refuse(line.id, why);
    quiet(line);
    enter(line, { is: "refused", why });
    if (why !== "unpaired") out(line, why);
    void run(line, async () => {
      if (line.attempt !== attempt) return;
      await end(line);
      endSession(line.id, why, driver);
    });
  }

  function begin(line: Line): void {
    if (stopping || line.attempt) return;
    const channel = deps.channels.channel(line.id), driver = channel && deps.driverOf(channel.kind);
    if (!channel?.on) return rest(line);
    startClock(line);
    if (!driver) return fell(line);
    // The public address is of the install: without it, nothing the service has to say would arrive. It is looked for again.
    const call = driver.can.needsPublicAddress ? deps.callAt(line.id) : null;
    if (driver.can.needsPublicAddress && !call) return fell(line);

    const attempt: Attempt = { stop: new AbortController(), opening: Promise.resolve(null), connection: null, onAt: null, over: false, closed: false };
    line.attempt = attempt;
    delete line.accountName;
    enter(line, { is: "connecting" });
    // Security: a connection already closed must not lay its old session over a new credential.
    const open = <A extends unknown[], T>(use: (...args: A) => T) => (...args: A): T => {
      if (attempt.closed) throw new Error("This connection is closed.");
      return use(...args);
    };
    const secrets = vault.secretsOf(line.id), session = vault.sessionOf(line.id), cursor = vault.cursorOf(line.id), address = vault.addressOf(line.id), known = address.read();
    const context: DriverContext = {
      ...(call ? { call } : {}),
      channel: { id: channel.id, kind: channel.kind, settings: channel.settings, ...(known === null ? {} : { address: known }) },
      address: open(address.write),
      accountName: open((value) => { line.accountName = oneLine(value); }),
      secrets: { read: open(secrets.read), write: open(secrets.write), clear: open(secrets.clear) },
      session: { read: open(session.read), names: open(session.names), commit: open(session.commit) },
      cursor: { read: open(cursor.read), write: open(cursor.write) },
      account: open((id) => {
        if (attempt.over) throw new Error("This connection is over.");
        const by = line.asked, notebook = accounts.take(line.id, id, by !== null && deps.channels.mayManage(by, line.id) ? () => deps.accountChanged(line.id, by) : null);
        if (!notebook) {
          refused(line, attempt, "signed-out", driver);
          throw new Error("This channel is of another account.");
        }
        return { read: open(notebook.read), write: open(notebook.write) };
      }),
      receive: async (message) => open(deps.receive)(line.id, message, { missed: attempt.onAt === null || message.at < attempt.onAt }),
      state(next) {
        if (attempt.over) return;
        if (next.is === "refused") refused(line, attempt, next.why, driver);
        else if (next.is === "down" || next.is === "off") fell(line);
        else if (next.is === "on") {
          const before = attempt.limited;
          attempt.onAt ??= Date.now();
          attempt.limited = next.limited;
          if (line.state.is === "on" && (before?.until !== next.limited?.until || before?.why !== next.limited?.why)) live(line, next.limited);
        }
        else if (next.is !== line.state.is) {
          if (next.is === "pairing" && line.asked !== null) stopClock(line); else startClock(line);
          enter(line, next);
        }
      },
      mayResend(id) {
        try { return !attempt.closed && deps.mayResend(line.id, id); }
        catch (error) { warn("whether a message may go again could not be told", line.id, error); return false; }
      },
      keeps(id) {
        try { return !attempt.closed && (deps.keeps?.(line.id, id) ?? false); }
        catch (error) { warn("whether a group may be kept could not be told", line.id, error); return false; }
      },
      notDelivered(id, why) { if (!attempt.closed) tell(line.id, () => deps.notDelivered(line.id, id, why)); },
      pairing(step) { if (!attempt.over) pairing.give(line.id, step); },
      signal: attempt.stop.signal,
    };
    attempt.opening = (async () => driver.open(context))().then((connection) => {
      attempt.connection = connection;
      if (attempt.over) return connection;
      attempt.onAt ??= Date.now();
      stopClock(line);
      const by = line.asked;
      line.asked = null;
      // Before it is said to be on, so that whoever reads then finds it.
      if (by !== null) tell(line.id, () => deps.connected(line.id, by));
      live(line, attempt.limited);
      return connection;
    }, (error: unknown) => {
      if (!attempt.over) { warn("a connection did not open", line.id, error); fell(line); }
      return null;
    });
  }

  /** Null while it is not on. */
  function connectionOf(id: string): MessengerConnection | null {
    const line = lines.get(id);
    return line?.state.is === "on" ? line.attempt?.connection ?? null : null;
  }

  return {
    /** Opens every channel wanted on, but one the service refused: that waits for someone. */
    start(): void {
      const channels = deps.channels.channels();
      sweeping ??= setInterval(() => tell("all", vault.sweep), SWEEP_MS).unref();
      vault.keepOnly(channels.map(({ id }) => id));
      for (const channel of channels) {
        const { id, on, kind } = channel;
        const line = lineOf(id), why = vault.refusalOf(id), driver = deps.driverOf(kind);
        line.channel = channel;
        // The server may have died between the refusal and the end of the session.
        if (why && driver) tell(id, () => endSession(id, why, driver));
        if (!on) tell(id, () => deps.over(id));
        else if (why) { enter(line, { is: "refused", why }); if (why !== "unpaired") out(line, why); }
        else void run(line, () => begin(line));
      }
    },

    /** Resolves once every connection is closed and what they were storing is stored; the database may close after it. */
    async stop(): Promise<void> {
      stopping = true;
      clearInterval(sweeping);
      for (const line of lines.values()) { quiet(line); line.leaving?.abort(); }
      await Promise.all([...lines.values()].map((line) => run(line, () => end(line))));
      for (const id of lines.keys()) pairing.give(id, null);
    },

    /** Opens the channel, with a new credential when `fields` brings one; how it goes is in `stateOf`. Only a channel
     * already turned on in the registry, where the caller's right and the policy are checked, and where the fields that
     * are not secret are kept. `by`: who asked, and who a change of account is put down to. */
    connect(id: string, fields: Readonly<Record<string, string>>, by: string): Promise<void> {
      if (stopping) throw new ConnectError("stopping");
      const channel = deps.channels.channel(id);
      if (!channel) throw new ConnectError("missing");
      if (!channel.on) throw new ConnectError("off");
      const driver = deps.driverOf(channel.kind);
      if (!driver) throw new ConnectError("kind");
      const secrets = vault.secretsOf(id), fresh = secretFields(driver.setup, fields, (name) => secrets.read(name) !== null), line = lineOf(id);
      line.channel = channel;
      return run(line, async () => {
        quiet(line);
        await end(line);
        if (stopping) return;
        if (fresh) vault.replace(id, fresh);
        else {
          vault.accept(id);
          // Left blank, it means none: what was typed for a connection that did not finish does not answer for it.
          for (const { name, forgotten } of driver.setup) if (forgotten) vault.drop(id, name);
        }
        // Read with the credential that was: the new one may open nothing for a while.
        delete line.accountName;
        line.falls = 0;
        line.asked = by;
        begin(line);
      });
    },

    /** Closes the channel and signs it out, once the registry has it off or gone. Gone, its credential goes too; `stays`: the
     * service may still have something of it, for someone to take off by hand. */
    async disconnect(id: string): Promise<{ stays: boolean; address?: true }> {
      const line = lineOf(id), left: { stays: boolean; address?: true } = { stays: false };
      await run(line, async () => {
        quiet(line);
        await end(line);
        rest(line);
        const channel = deps.channels.channel(id);
        if (channel) {
          line.channel = channel;
          if (!channel.on && !await signOut(line, "disabled")) console.warn(`channels: a channel turned off may not have signed out (${id})`);
          return;
        }
        left.stays = !await signOut(line, "removed");
        if (left.stays && line.channel && deps.driverOf(line.channel.kind)?.can.needsPublicAddress) left.address = true;
        vault.forget(id);
        lines.delete(id);
      });
      return left;
    },

    /** What its connection last said of its own address. */
    addressOf: (id: string): string | null => vault.addressOf(id).read(),
    accountNameOf: (id: string): string | null => lines.get(id)?.accountName || null,
    stateOf: (id: string): ConnectionState => lines.get(id)?.state ?? { is: "off" },
    pairingOf: (id: string, person: string): PairingStep => pairing.read(id, person),
    connectionOf,
    /** What may be kept of the groups may have changed (`keeps`). */
    regroup(): void {
      for (const id of lines.keys()) {
        try { connectionOf(id)?.regroup?.(); } catch (error) { warn("what is kept of its groups could not be settled", id, error); }
      }
    },
    /** Takes the bot out of a group of the channel. False when it may still be there. */
    leave: async (id: string, group: string): Promise<boolean> => await connectionOf(id)?.leave?.(group) ?? false,
  };
}
export type Supervisor = ReturnType<typeof createSupervisor>;
