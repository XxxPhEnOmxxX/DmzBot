// The Grok Bot move (the first-run popup, the import in Settings → Import & export, the "DmzBot MCP" connector and its
// routes) was retired in 2026-12-15-14 (docs/changes/decisions.md#grok-bot-sai). Only the record of what was done may
// still name it: docs/, .superpowers/ and the release notes. What stays on purpose is named nowhere here: the backup rule
// for an old grok-connector-key, and the popup's id kept as retired in electron/desktop-prefs.mjs.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const SELF = "scripts/testing/grok-bot-retired.test.ts";
const HISTORY = ["docs/", ".superpowers/", "announcements/releases.json"];
/** The tests that check a name is gone, by the name they check. */
const CHECKS_ABSENCE: Record<string, readonly string[]> = {
  "src/components/settings/settings-index.test.ts": ["dmzbot-mcp"],
};

const files = (): string[] =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "" && file !== SELF && !HISTORY.some((kept) => file.startsWith(kept)));

const read = (file: string): string | null => {
  try { return readFileSync(new URL(file, ROOT), "utf8"); } catch { return null; }
};

/** Each `file: name` where a file of `where` names one of `names`. */
const naming = (where: (file: string) => boolean, names: readonly string[]): string[] =>
  files().filter(where).flatMap((file) => {
    const text = read(file);
    return text === null ? [] : names.filter((name) => text.includes(name) && !CHECKS_ABSENCE[file]?.includes(name)).map((name) => `${file}: ${name}`);
  });

describe("the retired Grok Bot move", () => {
  it("is gone from the interface: no popup, no import, no DmzBot MCP, no texts", () => {
    const left = files().filter((file) => /^src\/components\/(GrokMovePopup|GrokMoveDialog|GrokConnector|GrokBotMark)\.|^src\/lib\/grok-move\./.test(file));
    const interfaceFile = (file: string) => file.startsWith("src/") || file.startsWith("scripts/testing/") || file.startsWith("electron/clean-workspace");
    expect([...left, ...naming(interfaceFile, ["GrokMovePopup", "GrokMoveDialog", "GrokConnector", "GrokBotMark", "lib/grok-move",
      "GROK_MOVE_NOTICE", "GROK_MOVE_POPUP", "grokMove.", "settings.import.grok", "grok_move_popup", "dmzbot-mcp"])]).toEqual([]);
  });
});
