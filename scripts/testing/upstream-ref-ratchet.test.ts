// Runtime code may not lean on the OpenMausBot repository. Each count is a file another open change detaches
// (docs/changes/README.md); a count may only go down. scripts/tighten-ratchets.mjs lowers the numbers at each release.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UPSTREAM, upstreamRefsIn } from "../tighten-ratchets.mjs";

const ROOT = new URL("../../", import.meta.url);
const ROOTS = ["server", "electron", "src", "shared", "deploy", "electron-builder.yml"];
const SKIP = /(\.test\.|\.node-test\.|\.electron\.test\.|\/e2e\/|\/testing\/)/;

const ALLOWED: Record<string, number> = {
  // 06: remote thread-rows flag and team library
  "server/team-library.ts": 2,
  "server/thread-rows/flag.ts": 1,
  // 07: announcements, upgrade prompts and release notes fetched by the server
  "shared/announcements.ts": 2,
  "shared/prompts-flag.ts": 1,
  "shared/release-notes.ts": 1,
  // 08: model manifest and the Windows browser engine binary
  "server/browser-engine-release.ts": 1,
  "server/model-manifest/manifest.ts": 1,
  // 09: identity: the Linux package's maintainer, documentation and issue links, upstream issues cited in comments
  "electron-builder.yml": 1,
  "server/browser/chrome/host-setup.ts": 1,
  "server/tool-schema-profile.ts": 1,
  "server/webhooks.ts": 1,
  "src/components/CustomDomainSettings.tsx": 1,
  "src/components/LinuxLocalControl.tsx": 2,
  "src/components/bot-settings/ToolSelectionCard.tsx": 1,
  "src/components/keys/VpsServersPanel.tsx": 1,
  "src/lib/app-links.ts": 1,
  "src/lib/browser-stream-client.ts": 1,
  "src/locales/de.json": 4,
  "src/locales/en.json": 4,
  "src/locales/es.json": 4,
  "src/locales/fa.json": 4,
  "src/locales/fr.json": 4,
  "src/locales/hi.json": 4,
  "src/locales/id.json": 4,
  "src/locales/it.json": 4,
  "src/locales/ja.json": 4,
  "src/locales/ko.json": 4,
  "src/locales/pl.json": 4,
  "src/locales/pt-br.json": 4,
  "src/locales/ru.json": 4,
  "src/locales/th.json": 4,
  "src/locales/tr.json": 4,
  "src/locales/uk.json": 4,
  "src/locales/vi.json": 4,
  "src/locales/zh-tw.json": 4,
  "src/locales/zh.json": 4,
  // 10: Cloud and accounts
  "src/components/CloudCancelPlan.tsx": 1,
  // 11: deploy branches locked by 2026-12-09-04, rewritten once DmzBot has an image and channel of its own (podman's
  // two documentation links are 09's)
  "deploy/install.sh": 6,
  "deploy/podman/install.sh": 9,
};

function counts(): Record<string, number> {
  const files = execFileSync("git", ["ls-files", "--", ...ROOTS], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((file) => file && !SKIP.test(file));
  const found: Record<string, number> = {};
  for (const file of files) {
    const n = upstreamRefsIn(readFileSync(new URL(file, ROOT), "utf8"));
    if (n > 0) found[file] = n;
  }
  return found;
}

describe("runtime code does not lean on the upstream repository", () => {
  it("names it no more often than written here", () => {
    const over = Object.entries(counts()).flatMap(([file, n]) =>
      n > (ALLOWED[file] ?? 0) ? [`${file} names ${UPSTREAM} ${n} times, more than ${ALLOWED[file] ?? 0}`] : []);
    expect(over, "Detach it, or register the change that will (docs/changes/README.md)").toEqual([]);
  });
});
