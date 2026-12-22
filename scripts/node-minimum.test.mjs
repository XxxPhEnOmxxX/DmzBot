import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { minimumNode, nodeAtLeast } from "./node-minimum.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("the project's Node version", () => {
  it("has the fix that stops Node swallowing exceptions after an fs call (nodejs/node c9f1d2d319)", () => {
    expect(nodeAtLeast(minimumNode(), "26.14.0")).toBe(true);
  });

  it("compares versions by number, part by part", () => {
    expect(nodeAtLeast("26.14.0", "26.14.0")).toBe(true);
    expect(nodeAtLeast("26.9.1", "26.14.0")).toBe(false);
    expect(nodeAtLeast("24.24.0", "26.14.0")).toBe(false);
    expect(nodeAtLeast("27.0.0", "26.14.0")).toBe(true);
  });

  it("is one exact version in every workflow and image, no older than the minimum", () => {
    const workflows = readdirSync(new URL("../.github/workflows/", import.meta.url)).filter((name) => name.endsWith(".yml"))
      .flatMap((name) => Object.values(parse(read(`.github/workflows/${name}`)).jobs).flatMap((job) => job.steps ?? []))
      .filter((step) => step.uses?.startsWith("actions/setup-node@")).map((step) => String(step.with["node-version"]));
    const images = ["Dockerfile", ".oss-scanner/Dockerfile"]
      .flatMap((path) => [...read(path).matchAll(/^FROM .*\bnode:(\S+)-bookworm-slim\b/gm)].map((match) => match[1]));
    expect(workflows.length).toBeGreaterThan(0);
    expect(images).toHaveLength(3);
    const versions = [...new Set([...workflows, ...images])];
    expect(versions).toEqual([expect.stringMatching(/^\d+\.\d+\.\d+$/)]);
    expect(nodeAtLeast(versions[0], minimumNode())).toBe(true);
  });
});
