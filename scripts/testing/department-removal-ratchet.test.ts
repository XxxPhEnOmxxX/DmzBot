// Departments are being replaced by groups (2026-12-13-11, F9). No file may name one more often than written here, and
// no new file may name one: a count only goes down, and the slice that removes departments ends at an empty list with
// reasons for what stays. The Chief of Staff went with them, so its name counts too (ADR 0033). "section" alone is a
// word of the screens too, so only the department's own forms are counted.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const ROOTS = ["server", "src", "shared", "packages", "skills"];
const SKIP = /(\.test\.|\.node-test\.|\/e2e\/|\/testing\/|package-fixtures|goldens|source-hashes)/;
/** Of the screen's JSON only the English pack is counted: the others follow it. */
const counted = (file: string) => !(file.startsWith("src/") && file.endsWith(".json")) || file === "src/locales/en.json";
export const DEPARTMENT = /[Dd]epartment|DEPARTMENT|[Dd]epartamento|[Cc]hief|CHIEF|managedSections|sidebar-sections|[Ss]ection-?[Cc]ontext|SECTION_CONTEXT|sectionKey|sectionsInUse|(?:store|state)\.sections\b|\.section\b/g;

const ALLOWED: Record<string, number> = {
  "packages/phone-protocol/src/bot-access.ts": 1,
  "packages/phone-protocol/src/capability-profiles.ts": 2,
  "packages/phone-protocol/src/team-setup.ts": 3,
  "packages/phone-protocol/src/wire.ts": 2,
  "server/agents-bridge-names.ts": 1,
  "server/app-settings/registry-config.ts": 3,
  "server/app-settings/registry-org.ts": 1,
  "server/bot-package.ts": 2,
  "server/config.ts": 2,
  "server/coordinator.ts": 1,
  "server/decider/fixtures/room-routing.json": 6,
  "server/drivers/agents-call.ts": 2,
  "server/drivers/agents-catalog-profile.ts": 3,
  "server/drivers/agents-catalog.ts": 1,
  "server/drivers/agents-claude-defer.ts": 4,
  // Stays: "chief" is a saved `capabilityProfile` value.
  "server/drivers/agents-group-tool.ts": 1,
  "server/drivers/agents-mcp.ts": 1,
  "server/drivers/antigravity-skills.ts": 1,
  // Stays: `section-contexts.json` is the data file's name on disk; renamed with no migration, the saved text is lost.
  "server/general-context.ts": 10,
  "server/harness-capabilities.ts": 1,
  "server/headless/main.ts": 1,
  // Stays: reads and writes the team file's `bots[].chief`.
  "server/headless/team-apply.ts": 6,
  // Stays: `bots[].chief` is a field of the team file people write (docs/headless-cli.md).
  "server/headless/team-file.ts": 9,
  "server/host/brief-cards.ts": 1,
  "server/host/delegated-level.ts": 2,
  "server/host/org-setup-host.ts": 1,
  "server/host/team-notices.ts": 5,
  "server/identity/internal-route-permissions.ts": 1,
  "server/index.ts": 4,
  "server/new-bot-defaults.ts": 2,
  "server/package-export.ts": 1,
  "server/routes/bot-skills.ts": 1,
  "server/routes/internal-org.ts": 2,
  "server/runtime-coordinator.ts": 6,
  "server/runtime/envelope.ts": 1,
  "server/runtime/level.ts": 4,
  "server/runtime/runtime.ts": 4,
  // Stays: `requester.chief` and `levelSource: "chief"` are saved with each run on disk.
  "server/runtime/store.ts": 2,
  // Stays: the saved run's `requester.chief` and `levelSource` value.
  "server/runtime/types.ts": 3,
  "server/self-help.ts": 6,
  "server/share.ts": 3,
  "server/skill-library.ts": 1,
  "server/store.ts": 3,
  "server/system-prompt.ts": 1,
  "server/team-library.ts": 2,
  "server/team-setup-requests.ts": 1,
  "shared/package-format.ts": 10,
  "shared/settings-places.ts": 3,
  "shared/share-folder.ts": 1,
  "shared/team-backup.ts": 1,
  "src/components/ActivitySection.tsx": 1,
  "src/components/CanvasComputers.tsx": 6,
  "src/components/ModelPicker.tsx": 1,
  "src/components/ModelPickerBusyMenu.tsx": 1,
  "src/components/PinnedCircleThreads.tsx": 2,
  "src/components/PluginsPanel.tsx": 7,
  "src/components/Sidebar.tsx": 13,
  "src/components/SidebarAttentionPanel.tsx": 2,
  "src/components/SidebarBotDrag.tsx": 10,
  "src/components/SidebarBotMenu.tsx": 1,
  "src/components/SidebarFooter.tsx": 2,
  "src/components/SidebarPinnedArea.tsx": 1,
  "src/components/SidebarRecentConversations.tsx": 1,
  "src/components/SidebarRoomDrag.tsx": 1,
  "src/components/SidebarSectionHeader.tsx": 5,
  "src/components/SidebarSections.tsx": 2,
  "src/components/TeamCanvas.tsx": 9,
  // Moved out of TeamMapPage.tsx: the General context keeps the route name until it is renamed (F9).
  "src/components/TeamMapPage.tsx": 2,
  "src/components/TriggersPage.tsx": 2,
  "src/components/bot-panel/panel-link.ts": 1,
  "src/components/bot-settings/ModelSection.tsx": 10,
  "src/components/bot-settings/OverviewSection.tsx": 2,
  "src/components/devices/DeviceRows.tsx": 1,
  "src/components/keys/KeysPage.tsx": 6,
  "src/components/keys/key-catalog.ts": 13,
  "src/components/published-apps/LocalAppsSection.tsx": 1,
  "src/components/published-apps/PublishedAppsPage.tsx": 1,
  "src/components/settings/SettingsNav.tsx": 8,
  "src/components/settings/StorageView.tsx": 2,
  "src/components/settings/pages/DataPages.tsx": 1,
  "src/components/settings/settings-index.ts": 23,
  "src/components/settings/settings-places.ts": 3,
  "src/lib/cross-unit-handoff.ts": 1,
  "src/lib/dmzbot-landing.ts": 1,
  "src/lib/folder-filter.ts": 2,
  "src/lib/folder-read.ts": 2,
  "src/lib/map-computers.ts": 2,
  "src/lib/onboarding.ts": 1,
  "src/lib/place-view.ts": 1,
  "src/lib/sidebar-layout.ts": 2,
  "src/lib/team-bulk-settings.ts": 1,
  "src/lib/team-canvas-computers.ts": 2,
  "src/lib/team-catalog.ts": 1,
  "src/lib/team-work-queue.ts": 2,
  "src/lib/use-connect-link.ts": 1,
  "src/locales/en.json": 54,
  "src/state/room-frames.ts": 3,
  "src/state/store.tsx": 6,
};

function counts(): Record<string, number> {
  const files = execFileSync("git", ["ls-files", "--", ...ROOTS], { cwd: ROOT, encoding: "utf8" }).split("\n")
    .filter((file) => /\.(ts|tsx|mjs|json|md)$/.test(file) && !SKIP.test(file) && counted(file));
  const found: Record<string, number> = {};
  for (const file of files) {
    const n = readFileSync(new URL(file, ROOT), "utf8").match(DEPARTMENT)?.length;
    if (n) found[file] = n;
  }
  return found;
}

describe("departments on their way out", () => {
  it("are named by no file more often than written here, and by no new one", () => {
    const over = Object.entries(counts()).flatMap(([file, n]) =>
      n > (ALLOWED[file] ?? 0) ? [`${file} names departments ${n} times, more than ${ALLOWED[file] ?? 0}`] : []);
    expect(over, "Use the group (2026-12-13-11); a merge of work begun before this ratchet says so where it raises a number").toEqual([]);
  });

  it("keeps no number for a file that no longer names them", () => {
    const found = counts();
    expect(Object.keys(ALLOWED).filter((file) => !found[file])).toEqual([]);
  });
});
