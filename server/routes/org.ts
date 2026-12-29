// The groups over HTTP (/api/org). The route table lets every active person read and change a group's people; who may
// really do so is the structure's own answer (server/identity/org.ts), asked for the person of the session. Every change goes
// through the operations (server/studio/structure-writes.ts), and is answered as it always was.
import { z } from "zod";

import { OrgError, ORG_LIMITS, type OrgRefusal } from "../identity/org.ts";
import { personKeyOf } from "../person-key.ts";
import { UNIT_CONTEXT_MAX_BYTES } from "../unit-context.ts";
import { UNIT_REACHES } from "../unit-wall.ts";
import { unitDefaultsSchema } from "../unit-defaults.ts";
import type { UnitDefaults } from "../../shared/org.ts";
import type { StructureWrite } from "../studio/structure-writes.ts";
import type { OrgHost } from "../host/org-host.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

const STATUS: Record<OrgRefusal, number> = {
  denied: 403, missing: 404, person: 404, name: 400, cycle: 409, depth: 409, units: 409, people: 409, "not-empty": 409, outside: 409, responsible: 409, bot: 404,
};

export const unitInput = z.object({
  name: z.string().max(ORG_LIMITS.name * 4),
  parentId: z.string().max(64).nullable().optional(),
  label: z.string().max(ORG_LIMITS.label * 4).optional(),
  defaultLevel: z.enum(["view", "chat"]).optional(),
}).strict();
const unitPatch = unitInput.partial().strict();
/** A new text, or `undo` naming the latest version, to go back to the text it replaced. */
const contextInput = (body: unknown) => z.union([
  z.object({ text: z.string().refine((value) => Buffer.byteLength(value, "utf8") <= UNIT_CONTEXT_MAX_BYTES) }).strict(),
  z.object({ undo: z.number().int().positive() }).strict(),
]).safeParse(body);
const CONTEXT = /^\/api\/org\/units\/([\w-]{1,64})\/context$/;
const DEFAULTS = /^\/api\/org\/units\/([\w-]{1,64})\/defaults$/;
const roleInput = z.object({ role: z.enum(["member", "responsible"]) }).strict();

const reachInput = z.object({ reach: z.enum(UNIT_REACHES) }).strict();
const coordinatorInput = z.object({ botId: z.string().max(128).nullable() }).strict();
const COORDINATOR = /^\/api\/org\/units\/([\w-]{1,64})\/coordinator$/;

const UNIT = /^\/api\/org\/units\/([\w-]{1,64})$/;
const PERSON = /^\/api\/org\/units\/([\w-]{1,64})\/people\/([\w-]{1,64})$/;

export function createOrgRoutes({ org, write, changed }: { org: OrgHost; write: StructureWrite; changed(): void }): RouteHandler {
  const unitOf = (id: string) => org.units().find((unit) => unit.id === id);
  /** An operation also takes a group's name, and a route only its id. */
  const byId = (id: string): string => {
    if (!unitOf(id)) throw new OrgError("missing");
    return id;
  };
  /** The same, for what only who changes the structure does: anyone else is refused first. */
  const ofStructure = (key: string, id: string): string => {
    if (!org.hasStructure(key)) throw new OrgError("denied");
    return byId(id);
  };
  const parentOf = (key: string, parentId: string | null | undefined) => (parentId === undefined ? {} : { parent: parentId === null ? "top" : ofStructure(key, parentId) });
  return async (ctx: RouteContext) => {
    const { req, res, path, method, auth, json, readBody } = ctx;
    if (path !== "/api/org" && !path.startsWith("/api/org/")) return PASS;
    // A script token reads each living group's id, name and parent, for `--team` (2026-12-13-11), and nothing else.
    if (auth.kind === "session" && auth.session.token && auth.session.userId && method === "GET" && path === "/api/org")
      return void json(res, 200, { units: org.view(personKeyOf(auth.session.userId)).units.map(({ id, parentId, name }) => ({ id, parentId, name })) });
    const session = auth.kind === "session" && !auth.session.token ? auth.session.userId : undefined;
    if (!session) return void json(res, 403, { error: "only a signed-in person reads or changes groups", code: "denied" });
    const key = personKeyOf(session);
    const done = (body: unknown = { ok: true }) => {
      changed();
      return void json(res, 200, body);
    };
    const bad = () => void json(res, 400, { error: "invalid request", code: "invalid" });
    try {
      if (method === "GET" && path === "/api/org") return void json(res, 200, org.view(key));
      if (method === "POST" && path === "/api/org/units") {
        const input = unitInput.safeParse(await readBody(req));
        if (!input.success) return bad();
        const { name, parentId, label, defaultLevel: level } = input.data;
        const { kept } = write(key, [{ op: "create_group", name, ...parentOf(key, parentId), ...(label === undefined ? {} : { label }), ...(level ? { level } : {}) }]);
        return done({ unit: unitOf(String(kept[0]!.id)) });
      }
      const unit = UNIT.exec(path)?.[1];
      if (unit && method === "PATCH") {
        const patch = unitPatch.safeParse(await readBody(req));
        if (!patch.success) return bad();
        const { name, parentId, label, defaultLevel: level } = patch.data;
        write(key, [{ op: "change_group", group: ofStructure(key, unit), ...(name === undefined ? {} : { name }), ...parentOf(key, parentId), ...(label === undefined ? {} : { label }), ...(level ? { level } : {}) }]);
        return done({ unit: unitOf(unit) });
      }
      if (unit && method === "DELETE") {
        write(key, [{ op: "archive_group", group: ofStructure(key, unit) }]);
        return done();
      }
      if (method === "PUT" && path === "/api/org/reach") {
        const body = reachInput.safeParse(await readBody(req));
        if (!body.success) return bad();
        write(key, [{ op: "set_reach", reach: body.data.reach }]);
        return done();
      }
      const led = COORDINATOR.exec(path)?.[1];
      if (led && method === "PUT") {
        const body = coordinatorInput.safeParse(await readBody(req));
        if (!body.success) return bad();
        const { botId } = body.data, group = byId(led);
        // Before the bot is looked for: a bot that is none, or a person's own, is one outside the group.
        if (botId !== null && !org.isBotOf(group, botId)) throw new OrgError(org.leads(key, group) ? "outside" : "denied");
        write(key, [{ op: "set_coordinator", group, bot: botId ?? "none" }]);
        return done();
      }
      const about = CONTEXT.exec(path)?.[1];
      if (about && method === "GET") return void json(res, 200, org.context(key, about));
      if (about && method === "PUT") {
        const body = contextInput(await readBody(req));
        if (!body.success) return bad();
        if ("undo" in body.data) {
          const { previous } = org.context(key, about);
          if (previous?.version !== body.data.undo) return void json(res, 409, { error: "The context changed since you read it." });
          write(key, [{ op: "undo_group_context", group: about }]);
        } else write(key, [{ op: "set_group_context", group: byId(about), text: body.data.text }]);
        return void json(res, 200, org.context(key, about));
      }
      const starts = DEFAULTS.exec(path)?.[1];
      if (starts && method === "GET") return void json(res, 200, org.defaults(key, starts));
      if (starts && method === "PUT") {
        const body = unitDefaultsSchema.safeParse(await readBody(req));
        if (!body.success) return bad();
        write(key, [{ op: "set_group_defaults", group: byId(starts), defaults: body.data as UnitDefaults }]);
        return void json(res, 200, org.defaults(key, starts));
      }
      const [, group, personId] = PERSON.exec(path) ?? [];
      if (group && personId && method === "PUT") {
        const body = roleInput.safeParse(await readBody(req));
        if (!body.success) return bad();
        write(key, [{ op: "add_person", group: byId(group), person: personId, role: body.data.role }]);
        return done();
      }
      if (group && personId && method === "DELETE") {
        write(key, [{ op: "remove_person", group: byId(group), person: personId }]);
        return done();
      }
    } catch (error) {
      if (!(error instanceof OrgError)) throw error;
      return void json(res, STATUS[error.code], { error: error.message, code: error.code });
    }
    return PASS;
  };
}
