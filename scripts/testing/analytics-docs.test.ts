// docs/analytics.md is the promise of what the app sends: its Events table has a row for exactly the product events the
// app can send, and the docs site shows the same page.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createEmailSignIn } from "../../server/account-signin.ts";
import { ANTIGRAVITY_NATIVE_CLI_ENV } from "../../server/drivers/antigravity-cli-install.ts";
import { ANTIGRAVITY_CLI_MANIFEST_BASE } from "../../server/drivers/antigravity-cli-release.ts";
import { MISTRAL_VIBE_STANDALONE } from "../../server/drivers/acp/mistral-vibe-release.ts";
import { OPENCODE_STANDALONE } from "../../server/drivers/acp/opencode-release.ts";
import { OPENCODE_MODEL_REFRESH_MS } from "../../server/drivers/acp/opencode-model-refresh.ts";
import { ENGINE_UPDATE_EVERY_MS } from "../../server/engine-updates.ts";
import { GH_STANDALONE } from "../../server/github/gh-release.ts";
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

  const DOCS = "apps/docs/content/docs/";
  const contacts = () => section(read("docs/analytics.md"), "## What DmzBot itself contacts");
  const thirdParty = () => section(read(`${DOCS}self-hosting/index.mdx`), "## What is still third party");
  const row = (text: string, host: string) => text.split("\n").find((line) => line.split("|")[1]?.includes(`\`${host}\``)) ?? "";

  it("says what the user pages about desktop updates say, as UPDATE_SOURCE does", () => {
    // electron/updater.mjs startUpdater: with UPDATE_SOURCE "none" the packaged app sets status "manual" and returns before it loads electron-updater.
    const CLAIMS = /\b(checks? for updates|automatic updates?|restart to update|offers the download|what the updater|newer builds include|every update|next update|updater\.log)\b/i;
    const pages = ["troubleshooting/updates.mdx", "troubleshooting/logs.mdx", "features/index.mdx", "getting-started/installation.mdx"];
    const claims = pages.flatMap((page) => [...read(`${DOCS}${page}`).matchAll(new RegExp(CLAIMS, "gi"))].map((match) => `${page}: ${match[0]}`));
    if (UPDATE_SOURCE.kind === "none") expect(claims).toEqual([]);
    if (UPDATE_SOURCE.kind === "none") expect(read(`${DOCS}troubleshooting/updates.mdx`)).toContain("This build checks for no updates of its own");
  });

  it("says emailed sign-in codes go through the server's own mail server, and are off without one", async () => {
    const signIn = createEmailSignIn({ allow: { admins: ["a@example.com"], members: [] }, env: {} });
    expect(signIn.enabled()).toBe(false);
    expect(await signIn.start("a@example.com", null)).toMatchObject({ ok: false });
    const pages = ["self-hosting/connected-servers.mdx", "self-hosting/server-plan.mdx"];
    expect(pages.filter((page) => /account service/i.test(read(`${DOCS}${page}`)))).toEqual([]);
    expect(pages.filter((page) => !read(`${DOCS}${page}`).includes("DMZ_SIGNIN_SMTP_URL"))).toEqual([]);
  });

  it("says the engine updater runs once a day on its own, in the host table and in the third-party list", () => {
    expect(ENGINE_UPDATE_EVERY_MS).toBe(24 * 60 * 60_000);
    const install = row(contacts(), "registry.npmjs.org");
    expect(install).not.toContain("Only when you add or update one");
    expect(install).toContain("once a day");
    expect(thirdParty()).toContain("once a day");
  });

  it("says OpenCode reads models.dev, that DmzBot asks it to read again every 3 hours, and that no DmzBot setting stops it", () => {
    // server/drivers/acp/opencode-go.ts: `models --refresh` per instance; OpenCode 2.x reads its catalog in each process it starts.
    expect(OPENCODE_MODEL_REFRESH_MS).toBe(3 * 60 * 60_000);
    const lines = [row(contacts(), "models.dev"), thirdParty().split("\n").find((item) => item.includes("`models.dev`")) ?? ""];
    for (const line of lines) {
      expect(line).not.toBe("");
      expect(line).toContain("OpenCode");
      expect(line).toContain("every 3 hours");
      expect(line).toContain("OpenCode 2.x");
      expect(line).toContain("no DmzBot setting");
      expect(line).not.toContain("Always");
      expect(line).not.toContain("DMZ_DISABLE_MODEL_CATALOG_FETCH");
    }
  });

  it("does not wire the models.dev catalog store anywhere, so its once-a-day fetch and switch are not documented", () => {
    const files = execFileSync("git", ["ls-files", "server", "shared", "electron"], { cwd: ROOT, encoding: "utf8" }).split("\n")
      .filter((file) => /\.(ts|mjs)$/.test(file) && !/\.(test|node-test)\./.test(file) && !file.startsWith("server/model-catalog/"));
    expect(files.filter((file) => read(file).includes("ModelCatalogStore"))).toEqual([]);
  });

  it("says when the Antigravity CLI is downloaded and when the GitHub token is checked", () => {
    const antigravity = row(contacts(), "antigravity-cli-auto-updater-974169037036.us-central1.run.app");
    expect(antigravity).toContain(`${ANTIGRAVITY_NATIVE_CLI_ENV}=1`);
    expect(row(contacts(), "api.github.com")).toContain("status is checked");
  });

  it("lists every host the engine downloads and the Antigravity updater contact", () => {
    // server/host/netlify-sites.ts NETLIFY_API: the host the publish step calls, only when asked to publish.
    const wanted = [
      ...GH_STANDALONE.hosts, ...OPENCODE_STANDALONE.hosts, ...MISTRAL_VIBE_STANDALONE.hosts,
      new URL(ANTIGRAVITY_CLI_MANIFEST_BASE).host, "storage.googleapis.com", "api.netlify.com",
    ];
    expect(wanted).toContain("release-assets.githubusercontent.com");
    expect([...new Set(wanted)].filter((host) => !contactedHosts(read("docs/analytics.md")).includes(host))).toEqual([]);
  });

  it("says the desktop app ships only as the unsigned Windows installer, with no macOS, Ubuntu or Linux build", () => {
    // ADR 0009 and 0016: a release carries only DmzBot-setup.exe and SHA256SUMS.txt; macOS and Linux run from source.
    const PLATFORM = /\b(macOS|Mac|Ubuntu|Linux)\b/;
    const SHIPPED = /\b(packages?|packaged|installers?|builds?|AppImage)\b|\.(deb|dmg)\b/i;
    const SIGNED = /\b(code-)?signed\b(?!\s+(in|out)\b)/i;
    const NEGATED =
      /\b(not|no|never|without)\s+([\w-]+\s+){0,4}?((code-)?signed|packages?|packaged|installers?|builds?|AppImage|\S*\.(deb|dmg))\b/gi;
    const claims = (page: string) => {
      const found: string[] = [];
      let heading = "", fenced = false;
      for (const line of read(`${DOCS}${page}`).split("\n")) {
        if (line.startsWith("```")) fenced = !fenced;
        if (fenced) continue;
        if (line.startsWith("## ")) heading = line;
        for (const sentence of line.replace(/\]\([^)]*\)/g, "]").split(/(?<=[.!?;])\s+/)) {
          const claim = sentence.replace(NEGATED, "");
          const promised = PLATFORM.test(`${heading} ${sentence}`) && SHIPPED.test(claim);
          if (promised || SIGNED.test(claim)) found.push(`${page}: ${sentence.trim()}`);
        }
      }
      return found;
    };
    const pages = ["features/index.mdx", "computers/local-computer.mdx", "getting-started/installation.mdx"];
    expect(pages.flatMap(claims)).toEqual([]);
    expect(section(read(`${DOCS}features/index.mdx`), "## Desktop experience")).toContain("A Windows installer (x64)");
  });
});
