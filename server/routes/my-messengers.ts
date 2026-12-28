// A person's own messenger accounts (ADR 0035). Only their own session, never a script token or a turn: whoever is
// linked speaks as the person. A code and the yes to it also ask who is at the keyboard again (reauth.ts), or an open
// browser would be enough to link someone else's phone.
// GET    /api/me/messengers                       what is linked, the codes and opened invitations that wait, and the channels to link by
// POST   /api/me/messengers/codes                 { channel } → a code to send there, and the link that carries it
// POST   /api/me/messengers/codes/<id>/confirm    { emailCode? } → the yes to who sent it; 409 with `needs: "email"` when the
//        person's address was never proven, and a code was sent to it
// DELETE /api/me/messengers/codes/<id>            the no: that code or invitation serves nobody any more
// DELETE /api/me/messengers/<id>                  undoes a link
import { z } from "zod";

import type { MessengerPeople } from "../identity/messenger-people.ts";
import { MessengerError } from "../identity/messengers.ts";
import { refused } from "../identity/replies.ts";
import type { IdentityServices } from "../identity/service.ts";
import { userError, type UserErrorKey } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export type MyMessengersRouteDeps = Pick<MessengerPeople, "of" | "startCode" | "confirmCode" | "refuseCode" | "unbind"> & Pick<IdentityServices, "sensitive">;

const CONFIRM = /^\/api\/me\/messengers\/codes\/([\w-]{1,64})\/confirm$/;
const CODE = /^\/api\/me\/messengers\/codes\/([\w-]{1,64})$/;
const LINKED = /^\/api\/me\/messengers\/([\w-]{1,64})$/;
const askSchema = z.object({ channel: z.string().min(1).max(128) }).strict();
const confirmSchema = z.object({ emailCode: z.string().regex(/^\d{6}$/).optional() }).strict();

const SAID: Partial<Record<MessengerError["code"], UserErrorKey>> = {
  missing: "serverError.messengers.missing", off: "serverError.messengers.off", code: "serverError.messengers.code", wrong: "serverError.messengers.wrong",
  taken: "serverError.messengers.taken", limit: "serverError.messengers.limit", mail: "serverError.messengers.mail",
};

export function createMyMessengersRoutes(people: MyMessengersRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const confirm = method === "POST" ? CONFIRM.exec(path)?.[1] : undefined, linked = method === "DELETE" ? LINKED.exec(path)?.[1] : undefined;
    const no = method === "DELETE" ? CODE.exec(path)?.[1] : undefined;
    const list = method === "GET" && path === "/api/me/messengers", ask = method === "POST" && path === "/api/me/messengers/codes";
    if (!list && !ask && !confirm && !linked && !no) return PASS;
    if (auth.kind !== "session" || auth.session.token || !auth.session.userId) return json(res, 403, userError("serverError.identity.forbidden"));
    const person = auth.session.userId;
    res.setHeader("cache-control", "no-store");
    try {
      if (list) return json(res, 200, people.of(person));
      if (linked) {
        people.unbind(person, linked);
        return json(res, 200, { ok: true });
      }
      if (no) {
        people.refuseCode(person, no);
        return json(res, 200, { ok: true });
      }
      if (refused(res, people.sensitive(auth.session.id, "messenger.link"))) return;
      if (ask) {
        const body = askSchema.safeParse(await readBody(req));
        if (!body.success) return json(res, 400, userError("serverError.messengers.refused"));
        return json(res, 201, people.startCode(person, body.data.channel));
      }
      const body = confirmSchema.safeParse(await readBody(req) ?? {});
      if (!body.success) return json(res, 400, userError("serverError.messengers.refused"));
      const done = await people.confirmCode(person, confirm!, body.data.emailCode);
      if (done.is === "email") return json(res, 409, { ...userError("serverError.messengers.emailFirst"), needs: "email", until: done.until });
      return json(res, 200, { id: done.id });
    } catch (error) {
      if (!(error instanceof MessengerError)) throw error;
      return json(res, error.status, userError(SAID[error.code] ?? "serverError.messengers.refused"));
    }
  };
}
