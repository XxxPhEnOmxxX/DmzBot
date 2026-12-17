// Routes for mailboxes. In local mode the install's own, for the owner or an admin (request-auth denies any route not on a
// client's allow-list). In server mode each person's own: the session says whose, never the request, so no one reaches
// another's. No answer ever carries a password.
import { z } from "zod";

import type { PersonEmail } from "../email/people.ts";
import type { EmailService } from "../email/service.ts";
import { may } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";
import { sessionPerson } from "./team-connections.ts";

const outgoing = z.object({
  smtpHost: z.string().trim().max(253).optional(),
  smtpPort: z.number().int().min(1).max(65_535).optional(),
  smtpSecurity: z.enum(["tls", "starttls"]).optional(),
  smtpUsername: z.string().trim().max(320).optional(),
  smtpPassword: z.string().max(4_096).optional(),
}).strict();

const body = outgoing.extend({
  address: z.string().trim().min(3).max(320),
  password: z.string().min(1).max(4_096),
  imapHost: z.string().trim().max(253).optional(),
  imapPort: z.number().int().min(1).max(65_535).optional(),
  username: z.string().trim().max(320).optional(),
}).strict();

const ACCOUNT = /^\/api\/email\/accounts\/([^/]{3,960})(?:\/(outgoing|test))?$/u;

export function createEmailRoutes(deps: { service: EmailService; people?: PersonEmail | null }): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/email" && !path.startsWith("/api/email/")) return PASS;
    let { service } = deps;
    if (deps.people) {
      const who = sessionPerson(auth);
      if (!who || !may(auth, "connections.own")) return json(res, 403, userError("serverError.mailbox.ownOnly"));
      service = deps.people.of(who.person);
    } else if (!may(auth, "connectors.manage")) return json(res, 403, userError("serverError.mailbox.adminOnly"));
    res.setHeader("Cache-Control", "no-store");
    const status = () => (deps.people ? deps.people.status(service, may(auth, "connectors.manage")) : service.status());
    if (path === "/api/email") return method === "GET" ? json(res, 200, status()) : json(res, 405, { error: "method not allowed" });
    if (path === "/api/email/accounts") {
      if (method !== "POST") return json(res, 405, { error: "method not allowed" });
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
      const parsed = body.safeParse(await readBody(req, 20_480));
      if (!parsed.success) return json(res, 400, userError("serverError.mailbox.addressAndPassword"));
      const answer = await service.connect(parsed.data);
      return json(res, 200, answer);
    }
    const one = ACCOUNT.exec(path);
    let address: string | null = null;
    try { address = one ? decodeURIComponent(one[1]!) : null; } catch {}
    if (!one || !address) return json(res, 404, { error: "not found" });
    if (!one[2]) {
      if (method !== "DELETE") return json(res, 405, { error: "method not allowed" });
      service.disconnect(address);
      return json(res, 200, status());
    }
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    // JSON only, so a form posted from another page can't send a message or change where mail goes.
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
    if (one[2] === "test") return json(res, 200, await service.sendTest(address));
    const fields = outgoing.safeParse(await readBody(req, 20_480));
    if (!fields.success) return json(res, 400, userError("serverError.mailbox.outgoingFields"));
    return json(res, 200, await service.checkOutgoing(address, fields.data));
  };
}
