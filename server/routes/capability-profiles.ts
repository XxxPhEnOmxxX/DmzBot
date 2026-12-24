// GET /api/capability-profiles: the ready-made profiles, their bots and what each bot keeps in spite of its own.
// PATCH /api/capability-profiles/:id { off }: what one turns off for all its bots; null puts the original list back.
// Both take `bots.manage` (identity/route-permissions.ts). A bot is tied to a profile by its own PATCH.
import { isCapabilityProfileId, parseProfileList, profileListRefusal } from "../../shared/capability-profiles.ts";
import type { AdminActionRow } from "../admin-activity.ts";
import type { CapabilityProfiles } from "../capability-profiles.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface CapabilityProfileRouteDeps {
  profiles: Pick<CapabilityProfiles, "list" | "get" | "adjust">;
  /** The bots whoever asks may see. */
  bots(auth: RequestAuth): readonly BotRecord[];
  /** An engine started ahead may hold the list as it was. */
  changed(): void;
  record(auth: RequestAuth, row: Omit<AdminActionRow, "at" | "actor">): void;
}

export function createCapabilityProfileRoutes({ profiles, bots, changed, record }: CapabilityProfileRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (method === "GET" && path === "/api/capability-profiles") {
      const shown = bots(auth);
      return json(res, 200, { profiles: profiles.list().map((profile) => ({
        ...profile,
        bots: shown.filter((bot) => bot.capabilityProfile === profile.id).map((bot) => ({ id: bot.id, name: bot.name, keeps: profile.off.filter((id) => bot.toolsOn?.includes(id)) })),
      })) });
    }
    const id = method === "PATCH" ? /^\/api\/capability-profiles\/([\w-]+)$/.exec(path)?.[1] : undefined;
    if (!id) return PASS;
    if (!isCapabilityProfileId(id)) return json(res, 404, { error: "no such profile" });
    const body = await readBody(req) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Object.keys(body).join() !== "off") return json(res, 400, { error: "send off: a list of capabilities, or null for the original list" });
    const off = body.off === null ? null : parseProfileList(body.off);
    if (off === null && body.off !== null) return json(res, 400, { error: profileListRefusal("off", body.off) });
    const before = profiles.get(id), profile = profiles.adjust(id, off);
    if (before.off.join() !== profile.off.join()) {
      record(auth, { category: "bot", action: "capability-profile.update", target: { kind: "capability-profile", id, name: profile.label }, changed: ["off"], before: { off: before.off }, after: { off: profile.off } });
      changed();
    }
    return json(res, 200, { profile });
  };
}
