// The groups over the internal team setup routes, for the person a bot's turn acts for (ADR 0014, item 4.2). The plan
// about groups is its own: `group_setup` sends it with `org`; the bot plans of a lead pass through. Security: with nobody in
// the conversation nothing is applied and no card is shown (ADR 0014, item 4.3; Q771).
import { isOrgPlan, OrgSetupError, type OrgSetupRequests } from "../org-setup-requests.ts";
import type { OrgHost } from "../host/org-host.ts";
import { OrgError } from "../identity/org.ts";
import type { UserError } from "../user-errors.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

export interface OrgTurn {
  botId: string;
  thread: string;
  /** Who asked for the turn. */
  actor?: string;
  /** The bot's owner, whose authority the turn does not go beyond. */
  owner: string | null;
  /** Started by a routine, webhook or channel: no person reads or answers. */
  unattended: boolean;
  /** The catalog of a lead, or of a group's coordinator, carries the groups itself (internal-team.ts). */
  chief: boolean;
  from?: { botId: string; name: string; color: string };
  /** The conversation holds content from outside (ADR 0022). */
  readOutside?: boolean;
}

export interface InternalOrgDeps {
  org: OrgHost;
  requests: OrgSetupRequests;
  turn(): OrgTurn;
  /** The internal block's own reader, which the gate and the routes after this one share: the request is read once. */
  readBody(): Promise<unknown>;
  /** Why this turn may make no plan at all, whoever is in its conversation (server/host/line-writes.ts). */
  closed?(plan: unknown): UserError | null;
  /** Records the refusal and tells the responsible (server/host/agent-denials.ts). */
  deny(turn: OrgTurn): void;
  changed(): void;
  /** The ones this person sees. */
  bots(person: string): Parameters<typeof orgCatalog>[2];
  decided(turn: OrgTurn, result: { requestId: string; detail: string; applied: boolean }): void;
}

export const NO_PERSON = "Changing groups needs a person in this conversation: nobody can confirm it, and no automation mandate allows it yet. Nothing changed.";
const NOT_MANAGER = "The person you act for manages no group.";

/** The groups a bot's person manages, with their people. `structure` sees every group's name, to create and move. */
export function orgCatalog(org: OrgHost, person: string, bots: readonly { id: string; name: string; unitId?: string }[] = []) {
  const view = org.view(person);
  const address = new Map(org.people().map((one) => [one.id, one.email]));
  return view.units.filter((unit) => unit.manages || view.structure).map((unit) => {
    // A bot learns the id its person chose, and not whom that comes to be: the resource bot asks, and nobody is named.
    const { turnsTo: _person, ...work } = unit.work ?? {};
    const inside = unit.manages ? bots.filter((bot) => bot.unitId === unit.id).map(({ id, name }) => ({ id, name })) : [];
    return {
      id: unit.id, name: unit.name, parent: unit.parentId, label: unit.label, level: unit.defaultLevel,
      ...(unit.manages && unit.people ? { people: unit.people.map(({ id, name, role }) => ({ id, name, email: address.get(id) ?? "", role })) } : {}),
      ...(inside.length ? { bots: inside } : {}),
      ...(unit.work ? { work } : {}),
    };
  });
}

export function createInternalOrgRoutes({ org, requests, turn, closed, deny, changed, decided, readBody, bots }: InternalOrgDeps): RouteHandler {
  /** One group's current text or defaults, for a bot about to propose others (Q788). The bot's owner bounds it too (ADR 0012). */
  function readGroup(now: OrgTurn, reference: string, res: RouteContext["res"], json: RouteContext["json"], read: (person: string, unitId: string) => object) {
    if (!now.actor || now.unattended) {
      deny(now);
      return json(res, 403, { error: NO_PERSON });
    }
    const named = org.units().filter((one) => one.name.toLocaleLowerCase() === reference.toLocaleLowerCase());
    const unit = org.units().find((one) => one.id === reference) ?? (named.length === 1 ? named[0] : undefined);
    if (!unit) return json(res, 404, { error: "There is no such group, or more than one has that name: use its id." });
    try {
      if (now.owner && now.owner !== now.actor) read(now.owner, unit.id);
      return json(res, 200, { group: { id: unit.id, name: unit.name }, ...read(now.actor, unit.id) });
    } catch (error) {
      if (!(error instanceof OrgError)) throw error;
      return json(res, error.code === "denied" ? 403 : 404, { error: error.message });
    }
  }

  return async ({ res, path, method, json, url }: RouteContext) => {
    if (method === "GET" && path === "/api/internal/team-setup-catalog") {
      const about = url.searchParams.get("context_of"), starts = url.searchParams.get("defaults_of");
      const now = turn();
      if (about !== null) return void readGroup(now, about, res, json, (person, id) => ({ context: org.context(person, id).text }));
      if (starts !== null) return void readGroup(now, starts, res, json, (person, id) => ({ defaults: org.defaults(person, id).own }));
      if (now.chief) return PASS;
      return now.actor && org.managesAny(now.actor) ? void json(res, 200, { groups: orgCatalog(org, now.actor, bots(now.actor)) }) : void json(res, 403, { error: NOT_MANAGER });
    }
    if (method !== "POST" || path !== "/api/internal/team-setup-requests") return PASS;
    const body = await readBody() as { plan?: unknown } | null;
    const refused = closed?.(body?.plan);
    if (refused) return void json(res, 403, refused);
    if (!isOrgPlan(body?.plan)) return PASS;
    const now = turn();
    if (!now.actor || now.unattended) {
      // Where the automation mandate comes in (ADR 0021, class "Dar acesso", Q771): an unattended turn whose mandate
      // carries the class applies here instead of being refused (2026-12-14-28, F2).
      deny(now);
      return void json(res, 403, { error: NO_PERSON });
    }
    try {
      const proposed = requests.submit({ botId: now.botId, threadId: now.thread, person: now.actor, owner: now.owner, plan: body!.plan, readOutside: now.readOutside, ...(now.from ? { from: now.from } : {}) });
      decided(now, proposed);
      if (proposed.applied) changed();
      return void json(res, 201, proposed);
    } catch (error) {
      if (!(error instanceof OrgError || error instanceof OrgSetupError)) throw error;
      const status = error instanceof OrgError ? (error.code === "denied" ? 403 : 409) : error.status;
      return void json(res, status, { error: error.message });
    }
  };
}
