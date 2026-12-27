import { describe, expect, it } from "vitest";

import { skillContentLoss } from "./skill-loss-guard.ts";
import { parseSkillReview, shownSkills, skillReviewPrompt } from "./skill-review.ts";

const BODY = [
  "---", "name: weekly-report", "description: Writes the weekly report.", "---", "",
  "# Weekly report", "",
  "## When to Use", "- \"write the weekly report\"", "",
  "## Procedure",
  "1. Read notes/status.md.",
  "2. Keep it to five bullets.",
  "3. Put risks last.",
  "4. Name an owner for every risk.",
  "5. Send it to the team channel.", "",
  "```sh", "# collect the numbers", "make numbers", "```", "",
  "## Pitfalls", "- Ask which week when the notes span two.", "",
  "## Verification", "- The report has at most five bullets.", "",
].join("\n");

describe("content loss when a skill is rewritten", () => {
  it("lets a correction change a sentence and add steps", () => {
    expect(skillContentLoss(BODY, BODY.replace("five bullets.", "three bullets."))).toBeNull();
    expect(skillContentLoss(BODY, BODY.replace("3. Put risks last.", "3. Put risks last.\n3b. Date each risk."))).toBeNull();
    expect(skillContentLoss(BODY, `${BODY}\n## Recipes\n- Paste the totals.\n`)).toBeNull();
    expect(skillContentLoss(BODY, BODY.replace("description: Writes the weekly report.", "description: Writes it."))).toBeNull();
  });

  it("refuses a section that goes away or loses a line", () => {
    expect(skillContentLoss(BODY, BODY.replace("## Pitfalls\n- Ask which week when the notes span two.\n\n", ""))).toContain("## Pitfalls");
    expect(skillContentLoss(BODY, BODY.replace("3. Put risks last.\n", ""))).toContain("## Procedure");
  });

  it("does not read a comment inside a code fence as a section", () => {
    expect(skillContentLoss(BODY, BODY.replace("# collect the numbers", "# gather the numbers"))).toBeNull();
  });

  it("refuses a rewrite from memory that keeps the shape and rewords most lines", () => {
    const reworded = BODY.replace(/^(\d\.|-) .*$/gm, "$1 Something else entirely, reworded at similar length.");
    expect(skillContentLoss(BODY, reworded)).toContain("rewrites");
  });

  it("refuses lines cut down to stubs", () => {
    const stubs = BODY.replace("Ask which week when the notes span two.", "Ask.".padEnd(4)).replace("Name an owner for every risk.", "Own.").replace("The report has at most five bullets.", "Ok.");
    expect(skillContentLoss(BODY, stubs.replace("Read notes/status.md.", "x"))).not.toBeNull();
  });

  it("refuses one long rule cut down to nothing much", () => {
    const long = BODY.replace("Put risks last.", `Put risks last, ${"each with its owner, date and next step, ".repeat(8)}always.`);
    expect(skillContentLoss(long, BODY)).toContain("characters");
  });

  it("keeps every frontmatter field", () => {
    const marked = BODY.replace("description:", "source: conversation\ndescription:");
    expect(skillContentLoss(marked, BODY)).toContain("source");
  });
});

const skills = [{ name: "weekly-report", description: "Writes the weekly report.", editable: true, enabled: true, sha256: "a".repeat(64), body: BODY }];
const { shown } = shownSkills(skills, "");
const answer = (change: Record<string, unknown>) => JSON.stringify({ changes: [change] });
const parse = (change: Record<string, unknown>) => parseSkillReview(answer(change), skills, shown);

describe("a review's change", () => {
  it("is refused, with its reason, when a rewrite or a patch would lose content", () => {
    const cut = BODY.replace("3. Put risks last.\n", "");
    for (const change of [
      { action: "update", signal: "outdated", skill_name: "weekly-report", skill_md: cut },
      { action: "patch", signal: "outdated", skill_name: "weekly-report", old_string: "3. Put risks last.\n", new_string: "" },
    ]) {
      const result = parse(change);
      expect(result.changes).toEqual([]);
      expect(result.refused).toEqual([{ name: "weekly-report", reason: expect.stringContaining("## Procedure") }]);
    }
  });

  it("names the signal that calls for it, or is refused", () => {
    const fixed = { action: "patch", skill_name: "weekly-report", old_string: "to five bullets.", new_string: "to three bullets." };
    for (const signal of ["correction", "technique", "outdated"]) {
      expect(parse({ ...fixed, signal }).changes).toEqual([expect.objectContaining({ name: "weekly-report", signal })]);
    }
    for (const signal of [undefined, "tidy-up"]) {
      const result = parse({ ...fixed, ...(signal ? { signal } : {}) });
      expect(result.changes).toEqual([]);
      expect(result.refused).toEqual([{ name: "weekly-report", reason: expect.stringContaining("signal") }]);
    }
  });

  it("is read when the skill inside the answer holds a code block, fenced answer or not", () => {
    const fixed = { action: "update", signal: "correction", skill_name: "weekly-report", skill_md: BODY.replace("to five bullets.", "to three bullets.") };
    for (const text of [answer(fixed), `\`\`\`json\n${answer(fixed)}\n\`\`\``, `Here it is:\n\`\`\`json\n${answer(fixed)}\n\`\`\``]) {
      expect(parseSkillReview(text, skills, shown).changes).toEqual([expect.objectContaining({ name: "weekly-report", skillMd: fixed.skill_md })]);
    }
  });

  it("is asked for with its signal", () => {
    const prompt = skillReviewPrompt({ botName: "Scout", transcript: "Person: hi", skills });
    expect(prompt).toContain('"signal": "correction" | "technique" | "outdated"');
  });
});
