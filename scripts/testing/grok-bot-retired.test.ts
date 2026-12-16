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
/** Names left on purpose, by file: a test that checks the name is gone, or a word that only looks like one. */
const LEFT_ON_PURPOSE: Record<string, readonly string[]> = {
  "src/components/settings/settings-index.test.ts": ["dmzbot-mcp"],
  "server/routes/setup-import.test.ts": ["/api/setup-import/grok"],
  "src/lib/notices.test.ts": ["grok-move-2026-11"],
  // The retired id stays accepted from an older page, and the test of that list says so.
  "electron/desktop-prefs.mjs": ["grok-move-2026-11"],
  "electron/desktop-prefs.node-test.mjs": ["grok-move-2026-11"],
  // A folder name in a test of a bot's own folder, nothing of the move's.
  "server/bot-box/turn-bot-folder.test.ts": ["grok-import"],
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
    return text === null ? [] : names.filter((name) => text.includes(name) && !LEFT_ON_PURPOSE[file]?.includes(name)).map((name) => `${file}: ${name}`);
  });

describe("the retired Grok Bot move", () => {
  it("is gone from the interface: no popup, no import, no DmzBot MCP, no texts", () => {
    const left = files().filter((file) => /^src\/components\/(GrokMovePopup|GrokMoveDialog|GrokConnector|GrokBotMark)\.|^src\/lib\/grok-move\./.test(file));
    const interfaceFile = (file: string) => file.startsWith("src/") || file.startsWith("scripts/testing/") || file.startsWith("electron/clean-workspace");
    expect([...left, ...naming(interfaceFile, ["GrokMovePopup", "GrokMoveDialog", "GrokConnector", "GrokBotMark", "lib/grok-move",
      "GROK_MOVE_NOTICE", "GROK_MOVE_POPUP", "grokMove.", "settings.import.grok", "grok_move_popup", "dmzbot-mcp"])]).toEqual([]);
  });

  it("is gone from the server: no routes, no connector, no handoff, nothing read from this computer for it", () => {
    const left = files().filter((file) =>
      /^server\/(grok-(assets|history|link|local|move-mcp|move)|host\/grok-handoff|testing\/grok-cache)\.|^shared\/grok-(import|link)\./.test(file));
    expect([...left, ...naming(() => true, ["/api/setup-import/grok", "grok-link", "grok-move-mcp", "grok-handoff", "grok-local", "grok-history",
      "grok-assets", "grok-import", "removeOldCursorSignIn"])]).toEqual([]);
  });

  it("is gone from the desktop and the measuring scripts: the installer asks for nothing for it, its id stays only where it is retired", () => {
    expect([...naming(() => true, ["grok-move-2026-11"]), ...naming((file) => file === "electron-builder.yml", ["Grok Bot"])]).toEqual([]);
  });

  it("is gone from the documentation site: no page for it, and no page links to it or names Grok Bot", () => {
    const site = (file: string) => file.startsWith("apps/docs/");
    const left = files().filter((file) => site(file) && file.endsWith("/move-from-grok-bot.mdx") && read(file) !== null);
    expect([...left, ...naming(site, ["move-from-grok-bot", "Grok Bot"])]).toEqual([]);
  });
});
