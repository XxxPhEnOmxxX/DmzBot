import { describe, expect, it } from "vitest";

import en from "./en.json";

const english = en as Record<string, string>;

// "Team" names the organization a Team Cloud belongs to, so the sidebar's groups of bots are departments.
const DEPARTMENT_COPY = [
  "sidebar.section.", "team.", "teamSettings.", "template.",
  "teamMemory.", "templateImport.", "botAccess.teams.",
  "botPanel.page.team", "composer.mention.team", "canvas.", "canvasComputers.",
  "place.view.autoTeam.line",
];
const words = (text: string) => text.replace(/\{\w+\}/g, "");

describe("the sidebar's groups of bots", () => {
  it("are never called teams", () => {
    const keys = Object.keys(english).filter((key) => DEPARTMENT_COPY.some((prefix) => key.startsWith(prefix)));
    expect(keys.filter((key) => /\bteams?\b/i.test(words(english[key]!)))).toEqual([]);
  });

  it("list only prefixes that exist", () => {
    const all = Object.keys(english);
    expect(DEPARTMENT_COPY.filter((prefix) => !all.some((key) => key.startsWith(prefix)))).toEqual([]);
  });
});
