// GET /api/internal/skill-read: a skill's guide or one of its files, the bot's own or built in, for the skill_read tool. Dispatched only
// inside the internal capability gate.
import type { CapabilityId } from "../../shared/capabilities.ts";
import { readBundledSkill } from "../bundled-skill-read.ts";
import type { SkillReadAnswer } from "../own-skill-read.ts";
import type { BundledSkill } from "../skill-library.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createInternalSkillReadRoutes(deps: { skills(): readonly BundledSkill[]; capabilities: readonly string[]; off: readonly CapabilityId[]; notConnected: readonly string[] | undefined; own?(name: string, file?: string): SkillReadAnswer | null }): RouteHandler {
  return async ({ method, path, url, res, json }) => {
    if (method !== "GET" || path !== "/api/internal/skill-read") return PASS;
    const name = url.searchParams.get("name") ?? "", file = url.searchParams.get("file") || undefined;
    const answer = deps.own?.(name, file) ?? readBundledSkill(deps.skills(), name, file, deps.capabilities, deps.off, deps.notConnected);
    return answer.ok ? json(res, 200, { text: answer.text }) : json(res, 404, { error: answer.error });
  };
}
