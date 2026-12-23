// GET /api/internal/skill-read: a built-in skill's guide or one of its files, for the skill_read tool. Dispatched only
// inside the internal capability gate.
import type { CapabilityId } from "../../shared/capabilities.ts";
import { readBundledSkill } from "../bundled-skill-read.ts";
import type { BundledSkill } from "../skill-library.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createInternalSkillReadRoutes(deps: { skills(): readonly BundledSkill[]; capabilities: readonly string[]; off: readonly CapabilityId[] }): RouteHandler {
  return async ({ method, path, url, res, json }) => {
    if (method !== "GET" || path !== "/api/internal/skill-read") return PASS;
    const answer = readBundledSkill(deps.skills(), url.searchParams.get("name") ?? "", url.searchParams.get("file") || undefined, deps.capabilities, deps.off);
    return answer.ok ? json(res, 200, { text: answer.text }) : json(res, 404, { error: answer.error });
  };
}
