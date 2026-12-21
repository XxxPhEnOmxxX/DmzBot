// GET /api/internal/skill-read: a built-in skill's guide or one of its files, for the skill_read tool. Dispatched only
// inside the internal capability gate.
import { readBundledSkill, type BundledSkill } from "../skill-library.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createInternalSkillReadRoutes(deps: { skills(): readonly BundledSkill[]; capabilities: readonly string[] }): RouteHandler {
  return async ({ method, path, url, res, json }) => {
    if (method !== "GET" || path !== "/api/internal/skill-read") return PASS;
    const answer = readBundledSkill(deps.skills(), url.searchParams.get("name") ?? "", url.searchParams.get("file") || undefined, deps.capabilities);
    return answer.ok ? json(res, 200, { text: answer.text }) : json(res, 404, { error: answer.error });
  };
}
