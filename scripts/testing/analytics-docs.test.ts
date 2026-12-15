// docs/analytics.md is the promise of what the app sends: its Events table has a row for exactly the product events the
// app can send, and the docs site shows the same page.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { UPDATE_SOURCE } from "../../shared/update-source.ts";

const ROOT = new URL("../../", import.meta.url);
const EVENT = /\b(?:track|capture)\(\s*["'`]([a-z][a-z0-9_]*)["'`]/g;

function sentEvents(): string[] {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "src"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(ts|tsx)$/.test(file) && !file.includes(".test."));
  const events = new Set<string>();
  for (const file of files) {
    for (const match of readFileSync(new URL(file, ROOT), "utf8").matchAll(EVENT)) events.add(match[1]!);
  }
  return [...events].sort();
}

/** The event names in the first column of the "## Events" table; one row may name several. */
function eventRows(docs: string): string[] {
  const start = docs.indexOf("\n## Events\n");
  const end = docs.indexOf("\n## ", start + 1);
  return docs.slice(start, end === -1 ? undefined : end).split("\n")
    .filter((line) => line.startsWith("| `"))
    .flatMap((line) => [...line.split("|")[1]!.matchAll(/`([^`]+)`/g)].map((match) => match[1]!));
}

const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8").replace(/\r\n/g, "\n");

const section = (text: string, heading: string) => {
  const start = text.indexOf(`\n${heading}\n`);
  if (start < 0) return "";
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end === -1 ? undefined : end);
};
/** From `start` to the next "## " heading. */
const passage = (text: string, start: string) => {
  const from = text.indexOf(start);
  if (from < 0) return "";
  const end = text.indexOf("\n## ", from + 1);
  return text.slice(from, end === -1 ? undefined : end);
};
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
/** A sentence that has DmzBot look for its own updates somewhere. */
const UPDATE_CHECK = /\b(update checks?|updates? \(`latest\.yml`|check for a newer release)\b/i;

/** The hosts named in the first column of the "## What DmzBot itself contacts" table. */
function contactedHosts(docs: string): string[] {
  return section(docs, "## What DmzBot itself contacts").split("\n")
    .filter((line) => line.startsWith("| ") && !/^\|\s*(Host|-)/.test(line))
    .flatMap((line) => [...line.split("|")[1]!.matchAll(/`([^`]+)`/g)].map((match) => match[1]!))
    .filter((name) => HOST.test(name));
}

describe("docs/analytics.md", () => {
  it("has an Events row for every event the app sends, and for no other", () => {
    const events = sentEvents();
    expect(events).toEqual(expect.arrayContaining(["app_opened", "app_snapshot", "api_key_saved", "message_sent"]));
    const rows = eventRows(read("docs/analytics.md"));
    expect(rows.filter((event) => !event.startsWith("$")).sort(), "Give each event its own row in docs/analytics.md").toEqual(events);
    expect(rows.filter((event) => event.startsWith("$")), "PostHog's own events the app causes").toEqual([]);
  });

  it("is the page the docs site shows", () => {
    const docs = read("docs/analytics.md");
    const site = read("apps/docs/content/docs/security/analytics.mdx");
    expect(site.slice(site.indexOf("\n---\n", 3) + "\n---\n".length)).toBe(docs.slice(docs.indexOf("\n") + 1));
  });

  it("names every host it lists in the self-hosting page's third-party list", () => {
    const hosts = contactedHosts(read("docs/analytics.md"));
    expect(hosts).toEqual(expect.arrayContaining(["models.dev", "raw.githubusercontent.com"]));
    const list = section(read("apps/docs/content/docs/self-hosting/index.mdx"), "## What is still third party");
    expect(list).not.toBe("");
    expect(hosts.filter((host) => !list.includes(`\`${host}\``))).toEqual([]);
  });

  it("says the api.github.com row carries the GitHub sign-in, so not that nothing about you is sent", () => {
    const row = section(read("docs/analytics.md"), "## What DmzBot itself contacts").split("\n")
      .find((line) => line.split("|")[1]?.trim() === "`api.github.com`");
    expect(row).toBeDefined();
    expect(row).not.toContain("nothing about you is sent");
    expect(row).toContain("GitHub sign-in");
  });

  it("says where DmzBot looks for its own updates, as UPDATE_SOURCE does", () => {
    const pages = [
      section(read("docs/analytics.md"), "## What DmzBot itself contacts"),
      section(read("apps/docs/content/docs/self-hosting/index.mdx"), "## What is still third party"),
      passage(read("apps/docs/content/docs/self-hosting/connected-servers.mdx"), "\nYour server is a standalone DmzBot"),
    ];
    for (const page of pages) {
      expect(page).not.toBe("");
      if (UPDATE_SOURCE.kind === "none") {
        expect(page).not.toMatch(UPDATE_CHECK);
        expect(page).toContain("This build checks for no updates of its own");
      } else {
        expect(page).toMatch(UPDATE_CHECK);
      }
    }
  });
});
