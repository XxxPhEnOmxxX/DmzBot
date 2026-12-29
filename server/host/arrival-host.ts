// Carries out what was asked for a person as they were invited, once they came in (2026-12-27-90, "A chegada"): the
// group first, then a bot of their own, which a channel may need to serve them, then each channel's invitation.
// Security: each part is done in the name of whoever invited, with what that person may do now. What could not be done
// is kept with why, and told once; what nobody foresaw goes on waiting, for the next start.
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
}

export function createArrivalHost({ identity: { arrivals, people, org, manages, messengers }, write, changed, ensureOwn, channels, inbox, language, report }: ArrivalHostDeps) {
  const running = new Map<string, Promise<void>>();
  const isIn = (id: string) => people.byId(id)?.state === "active";

  /** How the part ended, or null when it goes on waiting. */
  function group(personId: string, { by, unit, role }: KeptArrival & { unit: string }): Reason | "done" | null {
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
      report(error);
      return null;
    }
  }

  async function channel(personId: string, by: string, id: string, hasBot: boolean): Promise<Reason | "done" | null> {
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
      report(error);
      return null;
    }
  }

  /** Security: a group, a channel or a reason is named only to who manages that group and sees every channel that failed. */
  function tell(personId: string, { by, unit, unitState, channels: asked }: KeptArrival): void {
    const failed = asked.filter(({ state }) => state !== "done"), groupFailed = unitState !== null && unitState !== "done";
    if (!failed.length && !groupFailed) return;
    const seesAll = (person: { key: string; id: string }) =>
      (unit === null || manages.managesUnit(person.key, unit)) && failed.every(({ id }) => messengers.maySee(person.id, id));
    const deliver = (key: string, whole: boolean) => {
      const lang = language(key), name = people.byId(personId)!.name, why = (state: string) => serverLine(lang, REASONS[state as Reason]);
      const parts = whole ? [
        ...(groupFailed ? [serverLine(lang, "server.arrival.group", { name: org.read().units.get(unit!)!.name, why: why(unitState) })] : []),
        ...failed.map(({ id, state }) => serverLine(lang, "server.arrival.channel", { name: messengers.channel(id)!.name, why: why(state) })),
      ] : [];
      inbox().deliver(key, {
        kind: "notice", from: { name: "DmzBot" }, notify: "incident", title: serverLine(lang, "server.arrival.title"),
        text: whole ? serverLine(lang, "server.arrival.notDone", { name, parts: parts.join("; ") }) : serverLine(lang, "server.arrival.partNotDone", { name }),
      });
    };
    const inviter = people.byId(by);
    if (inviter?.state === "active") return deliver(inviter.key, seesAll(inviter));
    for (const person of people.active()) {
      if (person.id === personId) continue;
      const invites = people.permissionsOf(person.key)?.has("people.manage") === true;
      // With no group asked for, nobody manages it: only who manages people is told.
      const whole = (unit !== null || invites) && seesAll(person);
      if (whole || invites) deliver(person.key, whole);
    }
  }

  async function carryOut(personId: string): Promise<void> {
    const asked = arrivals.of(personId);
    if (!asked || !isIn(personId)) return;
    const waiting = asked.channels.filter(({ state }) => state === "waits");
    if (asked.unitState !== "waits" && !waiting.length) return;
    if (asked.unit !== null && asked.unitState === "waits") {
      const ended = group(personId, { ...asked, unit: asked.unit });
      if (ended) arrivals.settle(personId, { unit: ended });
      if (ended === "done") changed();
    }
    let hasBot = true;
    if (waiting.length && isIn(asked.by)) {
      try { ensureOwn(personKeyOf(personId)); } catch (error) { hasBot = false; report(error); }
    }
    for (const { id } of waiting) {
      const ended = await channel(personId, asked.by, id, hasBot);
      if (ended) arrivals.settle(personId, { channel: id, state: ended });
      if (ended === "done") changed();
    }
    const now = arrivals.of(personId);
    // One notice for each arrival: while a part waits, it is not over.
    if (now && now.unitState !== "waits" && now.channels.every(({ state }) => state !== "waits")) tell(personId, now);
  }

  /** Never throws: coming in does not depend on it. One at a time for each person. */
  function arrived(personId: string): Promise<void> {
    const under = running.get(personId);
    if (under) return under;
    const run = carryOut(personId).catch(report).finally(() => { running.delete(personId); });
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
