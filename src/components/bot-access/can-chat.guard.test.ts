import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = fileURLToPath(new URL("../..", import.meta.url));

/** What asks about viewing for another reason than opening a conversation. */
const OTHER_QUESTIONS = new Set([
  "lib/can-chat.ts", // canChat itself
  "components/bot-access/RoomComposer.tsx", // names the member of a room this person only views
  "components/publish-template.tsx", // publishing the bot as a template
  "components/studio/card/card-hold.tsx", // who changes the picture and pins the bot: who manages it without reading does too
]);

/** The rules themselves, the line that names why there is no composer, and the store that carries the flag. */
const SETTINGS_ONLY_OWNERS = new Set(["lib/can-chat.ts", "components/NewConversationInstead.tsx", "state/store.tsx"]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/u.test(entry.name) && !/\.(test|d)\.tsx?$/u.test(entry.name) ? [path] : [];
  });
}

describe("who may open a conversation with a bot", () => {
  it("is asked of canChat alone, so whoever manages a bot without reading it is offered nothing", () => {
    const asking = sources(src)
      .filter((path) => /yourAccess\s*[!=]==\s*["']view["']/u.test(readFileSync(path, "utf8")))
      .map((path) => relative(src, path).split(sep).join("/"))
      .filter((path) => !OTHER_QUESTIONS.has(path));
    expect(asking).toEqual([]);
  });

  it("asks canChat or readsChats about a bot managed without reading, never the flag itself", () => {
    const asking = sources(src)
      .filter((path) => /\.settingsOnly\b/u.test(readFileSync(path, "utf8")))
      .map((path) => relative(src, path).split(sep).join("/"))
      .filter((path) => !SETTINGS_ONLY_OWNERS.has(path));
    expect(asking).toEqual([]);
  });
});
