// `enabled` is only what a person or the bot chose with the switch. Whether a skill reaches a turn is skillInUse, which also
// knows it can be archived. A new read of `enabled` has to say here why the switch alone answers it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const READS = /\b(?:skill|entry|listing|copy|own|have|current|installed|input|previous|seen)\??\.enabled\b/g;
/** How many times each file reads the switch by itself, and why that is right. */
const SWITCH_ONLY: Record<string, [count: number, why: string]> = {
  "server/app-settings/registry-config.ts": [1, "answers a change of the switch with the switch as it now is"],
  "server/bot-overview.ts": [1, "its facts come from server/index.ts, which already asked skillInUse"],
  "server/headless/team-apply.ts": [6, "compares and writes the switch a team file declares"],
  "server/headless/team-file.ts": [1, "reads the switch a team file declares"],
  "server/host/skill-review-host.ts": [1, "hands the review the switch, with archived beside it"],
  "server/host/skill-switch-host.ts": [5, "changes and undoes the switch itself"],
  "server/host/skills-for-all-bots-host.ts": [1, "asks that someone switched the skill on before it goes to all bots, which also ends its archiving"],
  "server/host/skills-library.ts": [3, "names switched off, a library skill's switch, and the path of one that is archived and on"],
  "server/host/studio-host.ts": [1, "shows and changes the switch in the Studio"],
  "server/host/teammate-skills-host.ts": [1, "undoes a change of the switch only while it is as that change left it"],
  "server/imported-skills.ts": [1, "skills from this computer, which the curator never archives"],
  "server/org-library-releases.ts": [4, "skills an organization sent, which the curator never archives"],
  "server/package-export.ts": [1, "a template takes an archived skill as any other, by its switch"],
  "server/routes/bot-skills.ts": [2, "the switch as the Skills page sets it, and a library skill's"],
  "server/routes/bots-create.ts": [1, "the switch a new bot's skills are asked for with"],
  "server/routes/skills-for-all-bots.ts": [1, "offers a person to put it on all bots, which also ends its archiving"],
  "server/share.ts": [2, "a template takes an archived skill as any other, by its switch"],
  "server/skill-curator/state.ts": [1, "the definition of skillInUse"],
  "server/skill-curator/turn-reads.ts": [1, "a read of an archived skill counts, so that it comes back"],
  "server/skill-export.ts": [1, "a template takes an archived skill as any other, by its switch"],
  "server/skill-review.ts": [2, "tells the review the switch, with archived beside it"],
  "server/skill-share.ts": [2, "library skills, and sharing a learned one, which moves it to the library"],
  "server/skill-switch.ts": [2, "refuses a change that would leave the switch as it is"],
  "server/skills-for-all-bots-ops.ts": [3, "the switch of copies of a skill on all bots, which the curator never archives"],
  "server/skills-index.ts": [1, "a person's rules in an archived skill still stop a second skill for the same task"],
  "server/skills-library-migration.ts": [5, "carries the switch to the library, where the curator archives nothing"],
  "server/skills-migratable.ts": [1, "carries the switch to the library, where the curator archives nothing"],
  "server/skills.ts": [5, "the listing's switch, the setter itself, and a new skill, which is never archived"],
  "server/studio/items.ts": [2, "shows the switch in the Studio's lists"],
};
const skillFiles = () => execFileSync("git", ["ls-files", "-co", "--exclude-standard", "server"], { encoding: "utf8" }).trim().split("\n")
  .filter((file) => file.endsWith(".ts") && !/\.test\.|\/testing\/|\/skill-burger\//.test(file) && existsSync(file))
  .map((file) => [file, readFileSync(file, "utf8")] as const)
  .filter(([file, text]) => /skill/.test(file) || /\bskill\??\.enabled\b/.test(text));

it("every read of a skill's switch is counted here, with its reason", () => {
  const found = Object.fromEntries(skillFiles().map(([file, text]) => [file, [...text.matchAll(READS)].length] as const).filter(([, count]) => count > 0));
  expect(found).toEqual(Object.fromEntries(Object.entries(SWITCH_ONLY).map(([file, [count]]) => [file, count])));
  for (const [file, [, why]] of Object.entries(SWITCH_ONLY)) expect(why.length, file).toBeGreaterThan(20);
});
