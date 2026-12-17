// Who each routine, webhook and app event of server mode belongs to (ADR 0012, item 6): the person who made it, taken
// from the server's own records and never from a request's fields. Its turns act with what that person may do, and it
// is paused while they may not. Security invariant: nothing here keeps a permission; every answer reads identity.db again.
import type { AutomationPause } from "../../shared/routines.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";

/** Who is making or changing an item: a person themselves, or a bot's turn that person asked for ("" for nobody). */
export interface Editor { person: string; viaBot?: true }
export type AutomationKind = "routine" | "webhook" | "app";
export interface AutomationItem { id: string; createdBy?: string; enabled: boolean; pausedReason?: AutomationPause }
/** How a manager lets its items be paused and resumed. */
export interface AutomationSource {
  kind: AutomationKind;
  list(): readonly AutomationItem[];
  /** Turns the item off with the reason, and drops its runs that did not start. */
  pause(id: string, reason: AutomationPause): void;
  /** Takes the reason away and turns the item on again. */
  resume(id: string): void;
  /** Drops the runs that did not start of an item that is already off. */
  cancelQueued(id: string): void;
  runs?(): ReadonlyArray<{ id: string; routineId: string }>;
}

const AREA: Record<AutomationKind, Permission> = { routine: "routines.create", webhook: "webhooks.create", app: "webhooks.create" };
const PERSON = /^p_[\w-]{22}$/;

export const editorOf = (auth: RequestAuth): Editor | undefined =>
  auth.kind === "session" ? { person: personKey(auth.session) } : undefined;
export const botEditor = (actor: string | undefined): Editor => ({ person: actor ?? "", viaBot: true });
/** A saved author as it may be trusted: a person key, or nothing. */
export const savedAuthor = (value: unknown): string | undefined =>
  typeof value === "string" && PERSON.test(value) ? value : undefined;
export const savedPause = (value: unknown): AutomationPause | undefined =>
  value === "no-author" || value === "author-inactive" || value === "author-lacks-permission" ? value : undefined;
export const PAUSED_FOR_AUTHORITY = "This is paused until someone with the permission takes it over on screen.";
export const refusal = (message: string): Error => Object.assign(new Error(message), { status: 403 });

export interface AutomationAuthorityDeps {
  /** identity.db's people as they are now (identity/people-directory.ts). */
  people: { permissionsOf(key: string): ReadonlySet<Permission> | null };
  /** Told when a profile or a person changes. */
  watch?: ReadonlyArray<(listener: () => void) => unknown>;
}

export function createAutomationAuthority({ people, watch }: AutomationAuthorityDeps) {
  const sources: AutomationSource[] = [];
  const holds = (person: string, kind: AutomationKind) => people.permissionsOf(person)?.has(AREA[kind]) === true;
  /** Why the item may not run now; undefined when it may. */
  const blocked = (kind: AutomationKind, item: { createdBy?: string }): AutomationPause | undefined => {
    if (!item.createdBy) return "no-author";
    const permissions = people.permissionsOf(item.createdBy);
    if (!permissions) return "author-inactive";
    return permissions.has(AREA[kind]) ? undefined : "author-lacks-permission";
  };
  const settle = (source: AutomationSource, item: AutomationItem) => {
    const reason = blocked(source.kind, item);
    if (reason) {
      // An item the person turned off stays without a reason: the permission coming back must not turn it on.
      if (!item.enabled && !item.pausedReason) source.cancelQueued(item.id);
      else if (item.enabled || item.pausedReason !== reason) source.pause(item.id, reason);
    } else if (item.pausedReason && item.pausedReason !== "no-author") source.resume(item.id);
  };
  /** Pauses what lost its authority and resumes what has it back. One item that cannot be saved never stops the rest. */
  const reconcile = () => {
    for (const source of sources) {
      for (const item of source.list()) {
        try { settle(source, item); } catch (error) { console.error(`automations: could not check ${item.id}`, error); }
      }
    }
  };
  for (const subscribe of watch ?? []) subscribe(() => reconcile());
  return {
    reconcile,
    register(source: AutomationSource): void { sources.push(source); },
    blocked,
    /** Brings one item up to date right before it fires, and says why it may not. */
    check(kind: AutomationKind, id: string): AutomationPause | undefined {
      const source = sources.find((one) => one.kind === kind);
      const item = source?.list().find((one) => one.id === id);
      if (!source || !item) return undefined;
      settle(source, item);
      return blocked(kind, item);
    },
    /** The authority fields a new item starts with. A bot's turn makes one only for a person who may. */
    born(kind: AutomationKind, by: Editor | undefined): { createdBy?: string; enabled?: false; pausedReason?: AutomationPause } {
      if (by?.viaBot && !holds(by.person, kind)) throw refusal(`Whoever asked for this needs the ${AREA[kind]} permission.`);
      const createdBy = savedAuthor(by?.person);
      return createdBy ? { createdBy } : { enabled: false, pausedReason: "no-author" };
    },
    /** Whose the item behind this run is now, read when its turn begins. */
    authorOfRun(runId: string): string | undefined {
      const run = sources.flatMap((source) => source.runs?.() ?? []).find((one) => one.id === runId);
      return run && sources.flatMap((source) => source.list()).find((item) => item.id === run.routineId)?.createdBy;
    },
  };
}

export type AutomationAuthority = ReturnType<typeof createAutomationAuthority>;
