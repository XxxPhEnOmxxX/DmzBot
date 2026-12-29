// A bot has a browser when someone connected one and nobody turned it off (2026-12-27-89), and server/connections.ts alone
// answers that. A direct read of `browser` sees only the switch: it would hand a browser to a bot nobody gave one.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);

/** The files that still compare the switch itself, how many times, and why. A number only goes down. */
const DIRECT: Record<string, { reads: number; why: string }> = {
  "server/connections.ts": { reads: 1, why: "the answer itself" },
  "server/bot-overview.ts": { reads: 1, why: "reads the facts index.ts gives it, not a bot" },
  "server/bot-browser-profile.ts": { reads: 1, why: "the switch as it was saved, before and after a change" },
  "server/routes/bot-patch.ts": { reads: 1, why: "the switch as it was saved, against what is asked" },
  "server/host/may-connect.ts": { reads: 1, why: "the switch in the floor of who manages the bot, before anyone connects past it" },
  "server/studio/connection-operations.ts": { reads: 1, why: "the switch as it is saved, to say that it still closes what is being connected" },
  "server/host/mcp-requests.ts": { reads: 1, why: "another thing by that name: the answer came from a person's own browser" },
  "server/team-backup.ts": { reads: 1, why: "the switch as it was saved: a file says it only where it was a limit" },
  "server/headless/team-apply.ts": { reads: 3, why: "the switch as it was saved, against the team's file" },
};

/** The installation's own setting has the same name. */
const directReads = (source: string) => [...source.matchAll(/(\bfeatures)?\??\.browser\s*[!=]==\s*(?:false|true)\b/g)].filter(([, features]) => !features).length;

describe("who reads whether a bot has a browser", () => {
  it("knows a direct read when it sees one", () => {
    expect(directReads("if (bot.browser !== false && other?.browser === false) go();")).toBe(2);
    expect(directReads("cfg.features?.browser !== false; profile.browser === \"chrome\"; hasBrowser(bot);")).toBe(0);
  });

  it("asks server/connections.ts, but for the files listed", () => {
    const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "server"], { cwd: ROOT, encoding: "utf8" }).split("\n")
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("server/testing/"));
    const found = Object.fromEntries(files.map((file) => [file, directReads(readFileSync(new URL(file, ROOT), "utf8"))] as const).filter(([, reads]) => reads > 0));
    expect(found, "use hasBrowser(bot); a file with fewer reads has its number lowered here").toEqual(Object.fromEntries(Object.entries(DIRECT).map(([file, { reads }]) => [file, reads])));
  });
});
