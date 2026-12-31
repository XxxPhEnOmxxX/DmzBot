import { describe, expect, it } from "vitest";
import { join } from "node:path";

import type { CapabilityId } from "../../shared/capabilities.ts";
import { loadBundledSkills } from "../skill-library.ts";
import { createInternalSkillReadRoutes } from "./skill-read.ts";
import { PASS } from "./table.ts";

const skills = loadBundledSkills(join(process.cwd(), "skills"));

async function call(query: string, capabilities: string[] = [], method = "GET", path = "/api/internal/skill-read", off: CapabilityId[] = []) {
  let status = 0, body: any;
  const handler = createInternalSkillReadRoutes({ skills: () => skills, capabilities, off, notConnected: undefined });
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

  it("answers the bot's own skill before a built-in one of the same name, and a refusal of it as it is", async () => {
    const own = (name: string, file?: string) => name === "data-dashboards" ? { ok: true as const, text: `MINE ${file ?? ""}` } : name === "mine" ? { ok: false as const, error: "too long" } : null;
    let status = 0, body: any;
    const ask = async (query: string) => {
      await createInternalSkillReadRoutes({ skills: () => skills, capabilities: [], off: [], notConnected: undefined, own })({ method: "GET", path: "/api/internal/skill-read", url: new URL(`http://x/?${query}`), res: {} as never, json: (_res: unknown, code: number, value: unknown) => { status = code; body = value; } } as never);
      return [status, body];
    };
    expect(await ask("name=data-dashboards&file=a.md")).toEqual([200, { text: "MINE a.md" }]);
    expect(await ask("name=mine")).toEqual([404, { error: "too long" }]);
    expect((await ask("name=nobodys"))[1].error).toContain("No built-in skill");
  });

  it("refuses a skill nobody connected to the bot", async () => {
    const handler = createInternalSkillReadRoutes({ skills: () => skills, capabilities: [], off: [], notConnected: ["social-posts"] });
    let status = 0, body: any;
    await handler({ method: "GET", path: "/api/internal/skill-read", url: new URL("http://x/?name=social-posts"), res: {} as never, json: (_res: unknown, code: number, value: unknown) => { status = code; body = value; } } as never);
    expect([status, body]).toEqual([404, { error: expect.stringContaining("request_connection") }]);
  });

  it("passes on another route", async () => {
    expect((await call("", [], "POST")).answer).toBe(PASS);
  });
});
