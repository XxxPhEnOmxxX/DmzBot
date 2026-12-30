import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("opens a bot's configuration only through openBotSettings", () => {
  const files = globSync("src/**/*.{ts,tsx}").filter((file) => !/\.test\.tsx?$/.test(file) && file !== "src/state/store.tsx");
  expect(files.length).toBeGreaterThan(500);
  const asks = files.filter((file) => /dispatch\(\{ type: "configure"/.test(readFileSync(file, "utf8")));
  expect(asks.map((file) => file.replaceAll("\\", "/"))).toEqual(["src/components/bot-panel/panel-link.ts"]);
});
