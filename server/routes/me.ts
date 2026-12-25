// GET and PUT /api/me. On a self-hosted server the one profile (Settings → You and your bots → About you) is the owner's,
// and each signed-in person only chooses the name they go by here. In server mode a person reads { name, email, aboutMe }, the name and address being their account's, and changes aboutMe
// and their picture alone. There /api/me/learned lists what bots learned about them, and /api/me/learned/:id/remove takes one back.
// Anywhere else this answers 404.
import { z } from "zod";

import { botAvatarUrlSchema } from "../../shared/bot-avatar.ts";

import type { MemberProfile, MemberProfilePatch } from "../host/cloud-team-host.ts";
import { ABOUT_ME_MAX } from "../people-about.ts";
import { DATA_DIR } from "../config.ts";
import { personKey } from "../person-key.ts";
import { createSidebarFolders } from "../sidebar-folders.ts";
import { listLearnedFacts, removeLearned } from "../profile-learned.ts";
import { cleanDisplayName, DISPLAY_NAME_MAX, type PersonNames } from "../host/person-names.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../identity/session-record.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** Room over the limit: what is kept is cut to ABOUT_ME_MAX (people-about.ts). */
const ownBody = z.object({ aboutMe: z.string().max(ABOUT_ME_MAX * 2).optional(), avatarUrl: z.union([botAvatarUrlSchema, z.literal("")]).optional() })
  .strict().refine((body) => body.aboutMe !== undefined || body.avatarUrl !== undefined);

export interface MeRouteDeps {
  session(auth: RequestAuth): SessionRecord | null;
  profile(session: SessionRecord): MemberProfile;
  save(session: SessionRecord, patch: MemberProfilePatch): MemberProfile;
  /** After a save: the person's own windows and phones show it. */
  changed(): void;
  /** On a self-hosted server: the names people chose, and what each is called now (`shownAs`, in server mode the account's
   * name). Null anywhere else. */
  names?: { store: PersonNames; shownAs(session: SessionRecord): string } | null;
}

export function createMeRoutes(deps: MeRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    // What bots learned about this person, and taking one back: theirs alone, found from their session.
    const removal = /^\/api\/me\/learned\/([\w-]+)\/remove$/.exec(path);
    if (path === "/api/me/learned" || removal) {
      const own = deps.session(auth);
      if (!own?.identityPerson) return json(res, 404, { error: "not found" });
      const person = personKey(own);
      if (!removal) return method === "GET" ? json(res, 200, { learned: listLearnedFacts(person) }) : json(res, 405, { error: "method not allowed" });
      if (method !== "POST") return json(res, 405, { error: "method not allowed" });
      const removed = removeLearned(removal[1]!, deps.profile(own).aboutMe, (aboutMe) => { deps.save(own, { aboutMe }); }, person);
      if (!removed) return json(res, 404, { error: "That fact was already removed." });
      deps.changed();
      return json(res, 200, { aboutMe: deps.profile(own).aboutMe, learned: listLearnedFacts(person) });
    }
    if (path === "/api/me/folders") {
      const folders = createSidebarFolders(DATA_DIR);
      const session = deps.session(auth);
      // With no person behind the request, the computer's own arrangement.
      const person = session ? personKey(session) : "computer";
      if (method === "GET") return json(res, 200, { folders: folders.of(person) });
      if (method !== "PUT") return json(res, 405, { error: "method not allowed" });
      const given = await readBody(req, 256 * 1024);
      const saved = folders.save(person, (given as { folders?: unknown } | null)?.folders);
      return json(res, "error" in saved ? 400 : 200, saved);
    }
    if (path !== "/api/me") return PASS;
    const own = deps.session(auth);
    if (own?.identityPerson) {
      const answer = ({ email, aboutMe, avatarUrl }: MemberProfile) => json(res, 200, { name: deps.names?.shownAs(own) ?? "", email, aboutMe, ...(avatarUrl ? { avatarUrl } : {}) });
      if (method === "GET") return answer(deps.profile(own));
      if (method !== "PUT") return json(res, 405, { error: "method not allowed" });
      const given = ownBody.safeParse(await readBody(req, 64 * 1024));
      if (!given.success) return json(res, 400, { error: `send { aboutMe } (text of at most ${ABOUT_ME_MAX} characters), { avatarUrl } (a stored picture, or "" for none) or both. Your name and address are your account's.` });
      const saved = deps.save(own, given.data);
      deps.changed();
      return answer(saved);
    }
    if (deps.names) {
      const session = deps.session(auth);
      if (!session) return json(res, 404, { error: "This computer goes by the name in Settings → You and your bots → About you." });
      const { store, shownAs } = deps.names;
      if (method === "PUT") {
        const body = await readBody(req, 8 * 1024);
        const given = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).displayName : undefined;
        if (typeof given !== "string") return json(res, 400, { error: "send { displayName }: the name you go by here, or \"\" to clear it" });
        const name = given.trim() ? cleanDisplayName(given) : null;
        if (given.trim() && !name) return json(res, 400, { error: `Your name is at most ${DISPLAY_NAME_MAX} characters, without control characters` });
        store.save(session, name);
      } else if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      return json(res, 200, { displayName: store.of(session) ?? "", shownAs: shownAs(session) });
    }
    return json(res, 404, { error: "not found" });
  };
}
