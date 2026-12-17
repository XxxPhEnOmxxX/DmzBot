// Who each routine, webhook and app event of server mode belongs to (ADR 0012, item 6): the person who made it, taken
// from the server's own records and never from a request's fields. Its turns act with what that person may do.
// Security invariant: nothing here keeps a permission; every answer reads identity.db again.
import type { Permission } from "../../shared/identity/permissions.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";

/** Who is making or changing an item: a person themselves, or a bot's turn that person asked for ("" for nobody). */
export interface Editor { person: string; viaBot?: true }
export type AutomationKind = "routine" | "webhook" | "app";

const AREA: Record<AutomationKind, Permission> = { routine: "routines.create", webhook: "webhooks.create", app: "webhooks.create" };
const PERSON = /^p_[\w-]{22}$/;

export const editorOf = (auth: RequestAuth): Editor | undefined =>
  auth.kind === "session" ? { person: personKey(auth.session) } : undefined;
export const botEditor = (actor: string | undefined): Editor => ({ person: actor ?? "", viaBot: true });
/** A saved author as it may be trusted: a person key, or nothing. */
export const savedAuthor = (value: unknown): string | undefined =>
  typeof value === "string" && PERSON.test(value) ? value : undefined;

export interface AutomationAuthorityDeps {
  /** identity.db's people as they are now (identity/people-directory.ts). */
  people: { permissionsOf(key: string): ReadonlySet<Permission> | null };
  runs?(): ReadonlyArray<{ id: string; routineId: string }>;
  /** The routine, webhook or app event with this id, whichever it is. */
  items?(id: string): { createdBy?: string } | null | undefined;
}

export const refusal = (message: string): Error => Object.assign(new Error(message), { status: 403 });

export function createAutomationAuthority({ people, runs, items }: AutomationAuthorityDeps) {
  const holds = (person: string, kind: AutomationKind) => people.permissionsOf(person)?.has(AREA[kind]) === true;
  return {
    /** The authority fields a new item starts with. A bot's turn makes one only for a person who may. */
    born(kind: AutomationKind, by: Editor | undefined): { createdBy?: string } {
      if (by?.viaBot && !holds(by.person, kind)) throw refusal(`Whoever asked for this needs the ${AREA[kind]} permission.`);
      const createdBy = savedAuthor(by?.person);
      return createdBy ? { createdBy } : {};
    },
    /** Whose the item behind this run is now, read when its turn begins. */
    authorOfRun(runId: string): string | undefined {
      const run = runs?.().find((one) => one.id === runId);
      return run && items?.(run.routineId)?.createdBy;
    },
  };
}

export type AutomationAuthority = ReturnType<typeof createAutomationAuthority>;
