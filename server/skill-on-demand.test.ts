import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CapabilityId } from "../shared/capabilities.ts";
import { CONNECTABLE_SKILL_IDS } from "../shared/connections.ts";
import { readBundledSkill } from "./bundled-skill-read.ts";
import { bundledSkillParts, loadBundledSkills, type BundledSkill } from "./skill-library.ts";
import { buildSystemPrompt } from "./system-prompt.ts";

const skills = loadBundledSkills(join(process.cwd(), "skills"));
const parts = (over: Partial<Parameters<typeof bundledSkillParts>[0]> = {}) => bundledSkillParts({
  agents: true, toolScope: undefined, skills, capabilities: [], notConnected: undefined, texts: ["make a dashboard"], botNames: [], includeRoot: true, ...over,
});

describe("built-in skills loaded on demand", () => {
  it("sends an index with one line per skill and no body", () => {
    const [index, , injected] = parts();
    expect(index!.id).toBe("bundled-skills");
    expect(index!.text).toContain("skill_read");
    expect(index!.text).toContain("- data-dashboards: Build fast, good-looking pages and data dashboards");
    expect(index!.text).not.toContain("# Data dashboards and pages");
    expect(index!.text).not.toContain("<dmzbot-skill");
    expect(injected!.text).toBe("");
  });

  it("is the same text whatever the turn says", () => {
    expect(parts({ texts: ["hi"] })[0]!.text).toBe(parts({ texts: ["deploy my website to netlify"] })[0]!.text);
  });

  it("lists a skill that needs a capability apart, and only on a turn that has it", () => {
    const [index, turn] = parts({ capabilities: ["skillAuthoring"] });
    expect(index!.text).toBe(parts()[0]!.text);
    expect(index!.text).not.toContain("- create-verification-skill:");
    expect(turn!.id).toBe("turn-skills");
    expect(turn!.text).toContain("skill_read");
    expect(turn!.text).toContain("- create-verification-skill:");
    expect(turn!.text).not.toContain("- data-dashboards:");
    expect(parts()[1]!.text).toBe("");
  });

  it("keeps the stable half the same whether or not the turn has the capability", () => {
    const held = buildSystemPrompt("You are Kiwi.", "", parts({ capabilities: ["skillAuthoring"] }));
    const lacking = buildSystemPrompt("You are Kiwi.", "", parts());
    expect(held.stable).toBe(lacking.stable);
    expect(held.volatile).toContain("- create-verification-skill:");
    expect(lacking.volatile).toBe("");
  });

  it.each([
    ["an engine without the agents tools", { agents: false }],
    ["a bot whose selection refuses skill_read", { toolScope: { deny: ["mcp:agents:skill_read"] } }],
  ])("keeps injecting the triggered body for %s", (_case, over) => {
    const [index, turn, injected] = parts({ ...over, capabilities: ["skillAuthoring"] });
    expect(index!.text).toBe("");
    expect(turn!.text).toBe("");
    expect(injected!.id).toBe("skill-instructions");
    expect(injected!.text).toContain("# Data dashboards and pages");
  });

  const listed = (off: readonly CapabilityId[]) => parts({ off, capabilities: ["skillAuthoring"] }).slice(0, 2).flatMap((one) => [...one.text.matchAll(/^- ([\w-]+):/gm)].map((match) => match[1]));

  it("leaves out, and refuses to read, a skill that needs what the bot has off", () => {
    const all = listed([]);
    for (const [off, gone] of [
      [["pages"], ["connected-app-pages", "data-dashboards", "publish-to-netlify"]],
      [["data"], ["data-dashboards"]],
      [["skill-authoring"], ["create-verification-skill", "script-burgers"]],
      [["images"], ["animated-avatar", "video-studio"]],
      [["setup"], ["wrap-api"]],
      [["automations", "credentials", "voice"], []],
    ] as Array<[CapabilityId[], string[]]>) {
      expect(all.filter((id) => !listed(off).includes(id)).sort(), off.join()).toEqual(gone);
      for (const id of gone) {
        const answer = readBundledSkill(skills, id, undefined, ["skillAuthoring"], off, undefined);
        expect(answer, id).toMatchObject({ ok: false, error: expect.stringMatching(/turned off for you/) });
        expect((answer as { error: string }).error).not.toContain("your Settings");
      }
    }
  });

  it("does not inject the body of such a skill either", () => {
    expect(parts({ agents: false, off: ["pages"] })[2]!.text).toBe("");
    expect(parts({ agents: false })[2]!.text).toContain("# Data dashboards and pages");
  });

  it("reads a skill's guide, folder and other files", () => {
    const guide = readBundledSkill(skills, "data-dashboards", undefined, [], [], undefined);
    expect(guide).toMatchObject({ ok: true });
    expect((guide as { text: string }).text).toContain("# Data dashboards and pages");
    expect((guide as { text: string }).text).toContain(join(process.cwd(), "skills", "data-dashboards"));
    expect((guide as { text: string }).text).toContain("dashboard.html");
    expect((readBundledSkill(skills, "data-dashboards", "dashboard.html", [], [], undefined) as { text: string }).text).toContain("<");
  });

  it("refuses an unknown skill, a skill the turn lacks the capability for, and a file outside the folder", () => {
    expect(readBundledSkill(skills, "nope", undefined, [], [], undefined)).toMatchObject({ ok: false, error: expect.stringContaining("data-dashboards") });
    expect(readBundledSkill(skills, "create-verification-skill", undefined, [], [], undefined)).toMatchObject({ ok: false });
    for (const file of ["../wrap-api/SKILL.md", "/etc/hosts", "manifest.json", "missing.md"]) {
      expect(readBundledSkill(skills, "data-dashboards", file, [], [], undefined), file).toMatchObject({ ok: false });
    }
  });

  it("never follows a link out of a skill folder", () => {
    const root = mkdtempSync(join(tmpdir(), "skill-read-"));
    const directory = join(root, "mine");
    mkdirSync(directory);
    writeFileSync(join(root, "secret.txt"), "SECRET");
    symlinkSync(join(root, "secret.txt"), join(directory, "leak.txt"));
    const own: BundledSkill = { ...skills[0]!, directory, manifest: { ...skills[0]!.manifest, id: "mine", requiredCapabilities: [] } };
    expect(readBundledSkill([own], "mine", "leak.txt", [], [], undefined)).toMatchObject({ ok: false });
    expect((readBundledSkill([own], "mine", undefined, [], [], undefined) as { text: string }).text).not.toContain("leak.txt");
    rmSync(root, { recursive: true, force: true });
  });
});

// The two built-in skills that need no capability are connected to a bot like one (2026-12-27-89).
describe("a built-in skill nobody connected", () => {
  const BOTH = ["dmzbot-docs", "social-posts"] as const;
  const whole = (over: Partial<Parameters<typeof bundledSkillParts>[0]>) => parts({ texts: ["dmzbot settings: write a linkedin post"], ...over }).map((part) => part.text).join("\n");

  it("is every skill that asks for nothing, so a new one has to be decided", () => {
    const free = skills.filter(({ manifest }) => !manifest.requiredCapabilities.length && !manifest.needs?.length).map(({ manifest }) => manifest.id);
    expect(free).toEqual([...CONNECTABLE_SKILL_IDS]);
  });

  it.each(BOTH)("leaves %s out of the index, of what is injected and of skill_read", (id) => {
    const body = skills.find(({ manifest }) => manifest.id === id)!.instructions;
    for (const agents of [true, false]) {
      expect(whole({ agents, notConnected: [id] })).not.toContain(id);
      expect(whole({ agents, notConnected: [id] })).not.toContain(body);
      expect(whole({ agents })).toContain(agents ? `- ${id}:` : body);
    }
    for (const file of [undefined, "SKILL.md"]) {
      const answer = readBundledSkill(skills, id, file, [], [], [id]);
      expect(answer).toEqual({ ok: false, error: expect.stringContaining("request_connection") });
      expect(JSON.stringify(answer)).not.toContain(body.slice(-80));
    }
    const other = readBundledSkill(skills, "nope", undefined, [], [], [id]) as { error: string };
    expect(other.error).not.toContain(id);
  });
});
