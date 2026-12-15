import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/** The privacy texts say only what DmzBot does today: @devs is gone, and this build sends nothing. */
const LOCALES_DIR = "src/locales";
const catalogs = readdirSync(LOCALES_DIR).filter((file) => file.endsWith(".json") && file !== "source-hashes.json");
const catalog = (file: string): Record<string, string> => JSON.parse(readFileSync(join(LOCALES_DIR, file), "utf8"));
const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

const PRIVACY_KEY = /^(settings\.privacy\.|onboarding\.welcome\.usageData$)/;
/** A sentence that says something is sent, unless it says nothing is. */
const SENDS = {
  "en.json": { send: /\b(send|sends|sending|sent)\b/i, none: /\b(no|nothing|never|not)\b/i },
  "pt-br.json": { send: /(?<!\p{L})envi(a|am|ar|ado|ada|ados|adas|o)(?!\p{L})/iu, none: /(?<!\p{L})(não|nada|nunca|nenhum|nenhuma)(?!\p{L})/iu },
} as const;
const sentences = (text: string) => text.split(/(?<=[.!?])\s+/);

const PRIVACY_PAGES = ["docs/analytics.md", "apps/docs/content/docs/security/analytics.mdx"];
const PRIVACY_SOURCES = ["server/app-settings/registry-window.ts", "src/components/settings/settings-index.ts"];

const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  if (from < 0) return "";
  const to = text.indexOf(end, from + start.length);
  return text.slice(from, to < 0 ? undefined : to);
};
/** Privacy passages inside pages that are about more than privacy. */
const PRIVACY_PASSAGES = [
  { path: "README.md", rule: "en.json", passage: (text: string) => between(text, "\n## Privacy\n", "\n## ") },
  { path: "apps/docs/content/docs/security/index.mdx", rule: "en.json", passage: (text: string) => between(text, "\n- Settings → Privacy", "\n") },
  { path: "docs/contexts/interface-e-desktop/context.md", rule: "pt-br.json", passage: (text: string) => between(text, "\nTelemetria:", "\n") },
  { path: "apps/docs/content/docs/troubleshooting/index.mdx", rule: "en.json", passage: (text: string) => between(text, "\n## Report a bug", "\n## ") },
  { path: "apps/docs/content/docs/self-hosting/connected-servers.mdx", rule: "en.json", passage: (text: string) => between(text, "\nYour server is a standalone DmzBot", "\n## ") },
  { path: "apps/docs/content/docs/self-hosting/connected-servers.mdx", rule: "en.json", passage: (text: string) => between(text, "\n## Signing in does not go through DmzBot\n", "\n## ") },
  { path: "apps/docs/content/docs/self-hosting/server-plan.mdx", rule: "en.json", passage: (text: string) => between(text, "\n## If DmzBot is down\n", "\n## ") },
  { path: "apps/docs/content/docs/self-hosting/index.mdx", rule: "en.json", passage: (text: string) => between(text, "\n## What is still third party\n", "\n## ") },
] as const;

describe("privacy texts", () => {
  it("has a rule for every catalog", () => {
    expect(catalogs.sort()).toEqual(Object.keys(SENDS).sort());
  });

  it.each(catalogs)("%s names no @devs", (file) => {
    expect(Object.entries(catalog(file)).filter(([, text]) => text.includes("@devs"))).toEqual([]);
  });

  it.each(catalogs)("%s says nothing is sent, never that something is", (file) => {
    const rule = SENDS[file as keyof typeof SENDS];
    const claims = Object.entries(catalog(file)).filter(([key]) => PRIVACY_KEY.test(key))
      .flatMap(([key, text]) => sentences(text).filter((line) => rule.send.test(line) && !rule.none.test(line)).map((line) => `${key}: ${line}`));
    expect(claims).toEqual([]);
  });

  it.each([...PRIVACY_PAGES, ...PRIVACY_SOURCES])("%s names no @devs", (path) => {
    expect(read(path)).not.toContain("@devs");
  });

  it.each(PRIVACY_PASSAGES)("$path: the privacy passage names no @devs and never says something is sent", ({ path, rule, passage }) => {
    const text = passage(read(path));
    const { send, none } = SENDS[rule];
    expect(text).not.toBe("");
    expect(text).not.toContain("@devs");
    expect(sentences(text).filter((line) => send.test(line) && !none.test(line))).toEqual([]);
  });

  it.each(PRIVACY_PAGES)("%s opens saying this build sends nothing", (path) => {
    const page = read(path);
    const body = page.startsWith("---\n") ? page.slice(page.indexOf("\n---\n", 3) + 5) : page;
    expect(body.slice(0, body.indexOf("\n## "))).toContain("**This build sends nothing.**");
  });
});
