import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** The window of before, which goes away whole: nothing outside it opens it. */
const OLD_WINDOW = ["src/components/BotSettingsDialog.tsx", "src/testing/bot-settings.tsx"];

it("opens a bot's configuration only through openBotSettings", () => {
  const files = globSync("src/**/*.{ts,tsx}").filter((file) => !/\.test\.tsx?$/.test(file) && !OLD_WINDOW.includes(file));
  expect(files.length).toBeGreaterThan(500);
  const opens = files.filter((file) => [...readFileSync(file, "utf8").matchAll(/type: "toggleSettings"([^}]*)\}/g)].some(([, rest]) => !/open(: false|\?: boolean)/.test(rest!)));
  expect(opens).toEqual([]);
});
