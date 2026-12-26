// The groups over HTTP (/api/org). The route table lets every active person read and change a group's people; who may
// really do so is the structure's own answer (server/identity/org.ts), asked for the person of the session.
import { z } from "zod";

import { OrgError, ORG_LIMITS, type OrgRefusal } from "../identity/org.ts";
import { personKeyOf } from "../person-key.ts";
import { UNIT_CONTEXT_MAX_BYTES } from "../unit-context.ts";
import { UNIT_REACHES } from "../unit-wall.ts";
import { unitDefaultsSchema } from "../unit-defaults.ts";
import type { UnitDefaults } from "../../shared/org.ts";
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

export function createOrgRoutes({ org, changed }: { org: OrgHost; changed(): void }): RouteHandler {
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
        return input.success ? done({ unit: org.createUnit(key, input.data) }) : bad();
      }
      const unit = UNIT.exec(path)?.[1];
      if (unit && method === "PATCH") {
        const patch = unitPatch.safeParse(await readBody(req));
        return patch.success ? done({ unit: org.changeUnit(key, unit, patch.data) }) : bad();
      }
      if (unit && method === "DELETE") {
        org.archiveUnit(key, unit);
        return done();
      }
      if (method === "PUT" && path === "/api/org/reach") {
        const body = reachInput.safeParse(await readBody(req));
        if (!body.success) return bad();
        org.setReach(key, body.data.reach);
        return done();
      }
      const led = COORDINATOR.exec(path)?.[1];
      if (led && method === "PUT") {
        const body = coordinatorInput.safeParse(await readBody(req));
        if (!body.success) return bad();
        org.setCoordinator(key, led, body.data.botId);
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
          org.setContext(key, about, previous.text);
        } else org.setContext(key, about, body.data.text);
        return void json(res, 200, org.context(key, about));
      }
      const starts = DEFAULTS.exec(path)?.[1];
      if (starts && method === "GET") return void json(res, 200, org.defaults(key, starts));
      if (starts && method === "PUT") {
        const body = unitDefaultsSchema.safeParse(await readBody(req));
        if (!body.success) return bad();
        org.setDefaults(key, starts, body.data as UnitDefaults);
        return void json(res, 200, org.defaults(key, starts));
      }
      const [, group, personId] = PERSON.exec(path) ?? [];
      if (group && personId && method === "PUT") {
        const body = roleInput.safeParse(await readBody(req));
        if (!body.success) return bad();
        org.setPerson(key, group, personId, body.data.role);
        return done();
      }
      if (group && personId && method === "DELETE") {
        org.removePerson(key, group, personId);
        return done();
      }
    } catch (error) {
      if (!(error instanceof OrgError)) throw error;
      return void json(res, STATUS[error.code], { error: error.message, code: error.code });
    }
    return PASS;
  };
}
