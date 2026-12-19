import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadBundledSkills, selectBundledSkills } from "./skill-library.ts";

describe("dmzbot-docs skill guide", () => {
  const skills = loadBundledSkills(join(process.cwd(), "skills"));
  const guide = skills.find((skill) => skill.manifest.id === "dmzbot-docs")?.instructions ?? "";
  const ids = (text: string) => selectBundledSkills(text, [], skills).map((skill) => skill.manifest.id);

  it("mounts when the person asks about the app's own settings, and stays out of ordinary work", () => {
    for (const text of [
      "Where does DmzBot keep its bots?",
      "how do I change the approval level for one bot",
      "Open DmzBot 的配置文件在哪",
      "where are my bot's routines stored",
      "explain DMZ settings for connected apps",
      "DmzBot 设置里记忆开关是什么意思",
    ]) {
      expect(ids(text), text).toContain("dmzbot-docs");
    }
    for (const text of [
      "write a paragraph about my bot",
      "book a call for Friday",
      "fix the failing test in src/app.ts",
      "summarize this email",
      "chart our signups by month",
      "Build a bot settings form for my Discord bot",
      "send this photo to my phone",
      "compare prices on more than one site",
      "Send this photo to my other computer",
      "copy the report to my second computer",
      "run this script on more than one computer",
    ]) {
      expect(ids(text), text).not.toContain("dmzbot-docs");
    }
  });

  it("stays out when the app's name is only a bot's mention or speaker label, and mounts for a question about the app", () => {
    const named = (text: string) => selectBundledSkills(text, [], skills, ["DmzBot", "Writer Bot"]).map((skill) => skill.manifest.id);
    for (const text of [
      'What @DmzBot said: "The chart is ready."',
      "[From @DmzBot (bot): report on assignment a1: done]\nThat is @DmzBot's own account.",
      "@DmzBot can you chart our signups by month?",
      "DmzBot: I finished the chart.\nAna: thanks!",
      "Writer Bot: draft is in.\nDmzBot: reviewing it now.",
    ]) {
      expect(named(text), text).not.toContain("dmzbot-docs");
    }
    for (const text of ["como configuro o DmzBot?", "Ana: como configuro o DmzBot?", "@Writer Bot where are DmzBot settings kept?"]) {
      expect(named(text), text).toContain("dmzbot-docs");
    }
  });

  it("keeps the guide short, names the data folder, and every page it names exists", () => {
    expect(guide.split("\n").length).toBeLessThanOrEqual(110);
    expect(guide).toContain("~/.dmzbot/");
    expect(guide).toContain("config.json");
    expect(guide).toContain("bots/<botId>/SOUL.md");
    const pages = [...guide.matchAll(/`([a-z0-9-]+\.md)`/g)].map((match) => match[1]);
    expect(pages.length).toBeGreaterThan(20);
    for (const page of new Set(pages)) {
      expect(existsSync(join(process.cwd(), "docs", page)), page).toBe(true);
    }
  });

  it("sends questions about more than one device to the web-app page, the one way left to reach the workspace", () => {
    for (const text of [
      "Why can't I see my bots on my second computer?",
      "what syncs between devices",
      "using it on multiple devices",
      "How can I use the same bots on more than one computer?",
      "How can I use my bots on my phone?",
      "Can I use my bots on my other computer too?",
    ]) {
      expect(ids(text), text).toContain("dmzbot-docs");
    }
    expect(guide).toContain("`phone-web-app.md`");
    expect(guide).not.toContain("`multi-device.md`");
    expect(existsSync(join(process.cwd(), "docs", "phone-web-app.md"))).toBe(true);
  });

  it("sends the reader to the app before the docs, and never asks for a key to be quoted", () => {
    expect(guide).toContain("the app wins");
    expect(guide).toContain("never quote a key back");
    expect(guide).toContain("change them through the app or its API");
  });
});
