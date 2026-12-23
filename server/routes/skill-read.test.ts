import { describe, expect, it } from "vitest";
import { join } from "node:path";

import type { CapabilityId } from "../../shared/capabilities.ts";
import { loadBundledSkills } from "../skill-library.ts";
import { createInternalSkillReadRoutes } from "./skill-read.ts";
import { PASS } from "./table.ts";

const skills = loadBundledSkills(join(process.cwd(), "skills"));

async function call(query: string, capabilities: string[] = [], method = "GET", path = "/api/internal/skill-read", off: CapabilityId[] = []) {
  let status = 0, body: any;
  const handler = createInternalSkillReadRoutes({ skills: () => skills, capabilities, off });
  const answer = await handler({ method, path, url: new URL(`http://x${path}?${query}`), res: {} as never, json: (_res: unknown, code: number, value: unknown) => { status = code; body = value; } } as never);
  return { answer, status, body };
}

describe("GET /api/internal/skill-read", () => {
  it("answers a skill's guide", async () => {
    const { status, body } = await call("name=data-dashboards");
    expect(status).toBe(200);
    expect(body.text).toContain("# Data dashboards and pages");
  });

  it("answers one file, and 404 for what the turn may not read", async () => {
    expect((await call("name=data-dashboards&file=dashboard.html")).body.text).toContain("<");
    expect((await call("name=create-verification-skill")).status).toBe(404);
    expect((await call("name=create-verification-skill", ["skillAuthoring"])).status).toBe(200);
  });

  it("refuses a skill that needs what the bot has off", async () => {
    const { status, body } = await call("name=data-dashboards", [], "GET", undefined, ["pages"]);
    expect(status).toBe(404);
    expect(body.error).toContain("turned off for you (Pages and apps)");
  });

  it("passes on another route", async () => {
    expect((await call("", [], "POST")).answer).toBe(PASS);
  });
});
