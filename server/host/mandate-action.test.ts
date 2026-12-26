import { describe, expect, it } from "vitest";

import { actionTarget } from "./mandate-action.ts";

describe("the short name of what a waiting call acts on", () => {
  it("marks every value it cut, so that nothing reads it as the whole one", () => {
    const path = `/data/${"run/".repeat(40)}report.md`;
    expect(actionTarget({ path, title: "Report" })).toBe(`path: ${path.slice(0, 119)}…; title: Report`);
    const long = "a".repeat(200);
    const target = actionTarget({ to: long, path: long, title: long })!;
    expect(target).toHaveLength(240);
    expect(target.endsWith("…")).toBe(true);
    expect(actionTarget({ path: "/data/report.md" })).toBe("path: /data/report.md");
  });
});
