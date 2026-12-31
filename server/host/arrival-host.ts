// Carries out what was asked for a person as they were invited, once they came in (2026-12-27-90, "A chegada"): the
// group first, then a bot of their own, which a channel may need to serve them, then each channel's invitation.
// Security: each part is done in the name of whoever invited, with what that person may do now. What could not be done
// is kept with why, and told once; what nobody foresaw is told at once and tried again.
import type { KeptArrival } from "../identity/arrivals.ts";
import type { MessengerPeople } from "../identity/messenger-people.ts";
import { MessengerError, type MessengerRefusal } from "../identity/messengers.ts";
import { OrgError } from "../identity/org.ts";
import type { ServerIdentity } from "../identity/service.ts";
import { personKeyOf } from "../person-key.ts";
import { serverLine, type LineLanguage, type ServerLineKey } from "../server-lines.ts";
import type { StructureWrite } from "../studio/structure-writes.ts";
import type { PersonInbox } from "./person-inbox.ts";

const REASONS = {
  inviter: "server.arrival.why.inviter",
  denied: "server.arrival.why.denied",
  archived: "server.arrival.why.archived",
  off: "server.arrival.why.off",
  nobody: "server.arrival.why.nobody",
  mail: "server.arrival.why.mail",
} as const satisfies Record<string, ServerLineKey>;
type Reason = keyof typeof REASONS;

const OF_CHANNEL: Partial<Record<MessengerRefusal, Reason>> = {
  missing: "denied", denied: "denied", off: "off", "never-in": "nobody", person: "nobody", target: "nobody", mail: "mail",
};

export interface ArrivalHostDeps {
  identity: Pick<ServerIdentity, "people" | "org" | "manages" | "messengers"> & { arrivals: Pick<ServerIdentity["arrivals"], "of" | "settle" | "waiting"> };
  /** Runs the structure's operations and keeps them in its history. */
  write: StructureWrite;
  /** After each part that was done. */
  changed(): void;
  /** The person's own DmzBot, made if they have none. */
  ensureOwn(key: string): unknown;
  /** Null while the channels do not work on this server. */
  channels(): Pick<MessengerPeople, "of" | "invite"> | null;
  inbox(): Pick<PersonInbox, "deliver">;
  language: LineLanguage;
  /** What nobody foresaw. */
  report(error: unknown): void;
  /** Runs `run` after `ms`. */
  later?(run: () => void, ms: number): void;
}

/** The waits before each new try after what nobody foresaw; the last one repeats. */
const RETRY_MS = [60_000, 10 * 60_000, 60 * 60_000];

export function createArrivalHost({ identity: { arrivals, people, org, manages, messengers }, write, changed, ensureOwn, channels, inbox, language, report, later = (run, ms) => { setTimeout(run, ms).unref(); } }: ArrivalHostDeps) {
  const running = new Map<string, Promise<void>>();
  const isIn = (id: string) => people.byId(id)?.state === "active";
  /** For each arrival that broke: the tries made, whether one is set, and who already got the words that name nothing. */
  const broken = new Map<string, { tries: number; set: boolean; told: Set<string> }>();

  /** How the part ended, or null when it goes on waiting. */
  function group(personId: string, { by, unit, role }: KeptArrival & { unit: string }, unforeseen: (error: unknown) => void): Reason | "done" | null {
    const snapshot = org.read();
    // Whoever is there already stays as they are.
    if (snapshot.people.get(unit)?.has(personId)) return "done";
    if (!isIn(by)) return "inviter";
    if (snapshot.units.get(unit)?.archived !== false) return "archived";
    try {
      write(personKeyOf(by), [{ op: "add_person", group: unit, person: personId, role: role ?? "member" }]);
      return "done";
    } catch (error) {
      if (error instanceof OrgError && error.code === "denied") return "denied";
      unforeseen(error);
      return null;
    }
  }

  async function channel(personId: string, by: string, id: string, hasBot: boolean, unforeseen: (error: unknown) => void): Promise<Reason | "done" | null> {
    const accounts = channels();
    if (!accounts) return null;
    try {
      if (accounts.of(personId).channels.some((one) => one.id === id && one.linked)) return "done";
      if (!isIn(by)) return "inviter";
      await accounts.invite(by, personId, id);
      return "done";
    } catch (error) {
      const why = error instanceof MessengerError ? OF_CHANNEL[error.code] : undefined;
      // Without the bot that could not be made just now, nobody serving them says nothing yet.
      if (why && (why !== "nobody" || hasBot)) return why;
      unforeseen(error);
      return null;
    }
  }

  function notice(key: string, personId: string, parts: string[]): void {
    const already = broken.get(personId)?.told;
    if (!parts.length && already?.has(key)) return;
    const lang = language(key), name = people.byId(personId)!.name;
    inbox().deliver(key, {
      kind: "notice", from: { name: "DmzBot" }, notify: "incident", title: serverLine(lang, "server.arrival.title"),
      text: parts.length ? serverLine(lang, "server.arrival.notDone", { name, parts: parts.join("; ") }) : serverLine(lang, "server.arrival.partNotDone", { name }),
    });
    if (!parts.length) already?.add(key);
  }

  const managesPeople = (key: string) => people.permissionsOf(key)?.has("people.manage") === true;

  /** While a part waits after what nobody foresaw: nothing of it is named, to whoever invited or, once they are turned
   * off, to who manages people. */
  function tellWaiting(personId: string, by: string): void {
    const inviter = people.byId(by);
    if (inviter?.state === "active") return notice(inviter.key, personId, []);
    for (const person of people.active()) if (person.id !== personId && managesPeople(person.key)) notice(person.key, personId, []);
  }

  /** Security: a group, a channel or a reason is named only to who manages that group and sees every channel that failed. */
  function tell(personId: string, { by, unit, unitState, channels: asked }: KeptArrival): void {
    const failed = asked.filter(({ state }) => state !== "done"), groupFailed = unitState !== null && unitState !== "done";
    if (!failed.length && !groupFailed) return;
    const seesAll = (person: { key: string; id: string }) =>
      (unit === null || manages.managesUnit(person.key, unit)) && failed.every(({ id }) => messengers.maySee(person.id, id));
    const deliver = (key: string, whole: boolean) => {
      const lang = language(key), why = (state: string) => serverLine(lang, REASONS[state as Reason]);
      notice(key, personId, whole ? [
        ...(groupFailed ? [serverLine(lang, "server.arrival.group", { name: org.read().units.get(unit!)!.name, why: why(unitState) })] : []),
        ...failed.map(({ id, state }) => serverLine(lang, "server.arrival.channel", { name: messengers.channel(id)!.name, why: why(state) })),
      ] : []);
    };
    const inviter = people.byId(by);
    if (inviter?.state === "active") return deliver(inviter.key, seesAll(inviter));
    for (const person of people.active()) {
      if (person.id === personId) continue;
      const invites = managesPeople(person.key);
      // With no group asked for, nobody manages it: only who manages people is told.
      const whole = (unit !== null || invites) && seesAll(person);
      if (whole || invites) deliver(person.key, whole);
    }
  }

  const waits = ({ unitState, channels: asked }: KeptArrival) => unitState === "waits" || asked.some(({ state }) => state === "waits");

  async function carryOut(personId: string, unforeseen: (error: unknown) => void): Promise<void> {
    const asked = arrivals.of(personId);
    if (!asked || !isIn(personId)) return;
    const waiting = asked.channels.filter(({ state }) => state === "waits");
    if (asked.unitState !== "waits" && !waiting.length) return;
    if (asked.unit !== null && asked.unitState === "waits") {
      const ended = group(personId, { ...asked, unit: asked.unit }, unforeseen);
      if (ended) arrivals.settle(personId, { unit: ended });
      if (ended === "done") changed();
    }
    let hasBot = true;
    if (waiting.length && isIn(asked.by)) {
      try { ensureOwn(personKeyOf(personId)); } catch (error) { hasBot = false; unforeseen(error); }
    }
    for (const { id } of waiting) {
      const ended = await channel(personId, asked.by, id, hasBot, unforeseen);
      if (ended) arrivals.settle(personId, { channel: id, state: ended });
      if (ended === "done") changed();
    }
    const now = arrivals.of(personId);
    // How it ended is told when no part waits any more.
    if (now && !waits(now)) { tell(personId, now); broken.delete(personId); }
  }

  /** After a run in which something broke and left a part waiting: another try, and whoever invited told now. */
  function again(personId: string): void {
    let asked: KeptArrival | null | undefined;
    // A request that cannot even be read is tried again too, with nobody to tell yet; what broke was already reported.
    try { asked = arrivals.of(personId); } catch { asked = undefined; }
    if (asked === null || (asked && !waits(asked))) return;
    const kept = broken.get(personId) ?? { tries: 0, set: false, told: new Set<string>() };
    broken.set(personId, kept);
    if (!kept.set) {
      kept.set = true;
      later(() => { kept.set = false; void arrived(personId); }, RETRY_MS[Math.min(kept.tries++, RETRY_MS.length - 1)]!);
    }
    if (asked) tellWaiting(personId, asked.by);
  }

  /** Never throws: coming in does not depend on it. One at a time for each person. */
  function arrived(personId: string): Promise<void> {
    const under = running.get(personId);
    if (under) return under;
    let broke = false;
    const unforeseen = (error: unknown) => { broke = true; report(error); };
    const run = carryOut(personId, unforeseen).catch(unforeseen).then(() => { if (broke) again(personId); }).catch(report)
      .finally(() => { running.delete(personId); });
    running.set(personId, run);
    return run;
  }

  return {
    arrived,
    /** At the start: what a stop left halfway. */
    async resume(): Promise<void> {
      for (const personId of arrivals.waiting()) await arrived(personId);
    },
  };
}
