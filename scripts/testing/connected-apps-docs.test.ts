// apps/docs/content/docs/connected-apps/index.mdx says what the code does: connected apps work only with the person's own
// Composio key (the 2026-12-09-10 removed the managed service; 2026-12-15-07).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { SETTINGS_PLACES } from "../../shared/settings-places.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8").replace(/\r\n/g, "\n");
const PAGE = "apps/docs/content/docs/connected-apps/index.mdx";
const english = JSON.parse(read("src/locales/en.json")) as Record<string, string>;

/** A sentence that promises a connected-apps service DmzBot runs, a Cloud, or a build that has one. "Self-hosted" is
 * the person's own Composio, so only a bare "hosted" counts. */
const GONE = /\b(managed|official|packaged|provision(s|ed)?|signed (desktop )?app)\b|\bCloud\b|(?<!self-)\bhosted\b|\binstallers?\b.*\bincludes?\b/i;

function sentences(text: string): string[] {
  const found: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    if (fenced) continue;
    for (const sentence of line.replace(/\]\([^)]*\)/g, "]").split(/(?<=[.!?;])\s+/)) found.push(sentence.trim());
  }
  return found;
}

describe("connected-apps/index.mdx", () => {
  it("names no managed connected-apps service, no Cloud and no official or packaged build", () => {
    expect(sentences(read(PAGE)).filter((sentence) => GONE.test(sentence))).toEqual([]);
  });

  it("sends the person to the Composio key row Settings really has, and to the variable the server reads", () => {
    const page = read(PAGE);
    const keys = SETTINGS_PLACES.find((place) => place.id === "keys")!;
    expect(page).toContain(keys.path);
    expect(page).toContain(`**${english["keys.section.apps"]}**`);
    expect(page).toContain(`**${english["keys.composio.keyLabel"]}**`);
    expect(page).toContain(`**${english["keys.composio.signIn.button"]}**`);
    // No screen shows "Self-host connected apps" any more; the key row is the place.
    expect(page).not.toContain(english["settings.connections.selfHost"]);
    expect(read("server/config.ts")).toContain("process.env.COMPOSIO_API_KEY");
    expect(page).toContain("`COMPOSIO_API_KEY`");
  });
});
