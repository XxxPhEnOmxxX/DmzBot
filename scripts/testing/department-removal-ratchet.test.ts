// Departments are being replaced by groups (2026-12-13-11, F9). No file may name one more often than written here, and
// no new file may name one: a count only goes down, and the slice that removes departments ends at an empty list with
// reasons for what stays. "section" alone is a word of the screens too, so only the department's own forms are counted.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const ROOTS = ["server", "src", "shared", "packages", "skills"];
const SKIP = /(\.test\.|\.node-test\.|\/e2e\/|\/testing\/|package-fixtures|goldens|source-hashes)/;
/** Of the screen's JSON only the English pack is counted: the others follow it. */
const counted = (file: string) => !(file.startsWith("src/") && file.endsWith(".json")) || file === "src/locales/en.json";
export const DEPARTMENT = /[Dd]epartment|DEPARTMENT|[Dd]epartamento|[Cc]hiefOfStaff|managedSections|sidebar-sections|[Ss]ection-?[Cc]ontext|SECTION_CONTEXT|sectionKey|sectionsInUse|(?:store|state)\.sections\b|\.section\b/g;

const ALLOWED: Record<string, number> = {
  "packages/phone-protocol/src/board.ts": 2,
  "packages/phone-protocol/src/bot-access.ts": 6,
  "packages/phone-protocol/src/bot-limit.ts": 1,
  "packages/phone-protocol/src/default-bot.ts": 3,
  "packages/phone-protocol/src/departments.ts": 13,
  "packages/phone-protocol/src/share-card.ts": 3,
  "packages/phone-protocol/src/team-setup.ts": 3,
  "packages/phone-protocol/src/wire.ts": 9,
  "server/agent-links/reach.ts": 1,
  "server/app-settings/registry-config.ts": 1,
  "server/app-settings/registry-org.ts": 1,
  "server/bot-package.ts": 1,
  "server/bot-responsibility.ts": 1,
  "server/bot-visibility.ts": 29,
  "server/chief-of-staff.ts": 4,
  "server/config.ts": 2,
  "server/default-bot.ts": 2,
  "server/default-groups.ts": 8,
  "server/department-access.ts": 16,
  "server/department-defaults.ts": 5,
  "server/drivers/agents-call.ts": 2,
  "server/drivers/agents-share-tool.ts": 1,
  "server/drivers/antigravity-skills.ts": 1,
  "server/host/app-suggestions.ts": 2,
  "server/host/bot-access-gate.ts": 5,
  "server/host/bot-delete-refusal.ts": 1,
  "server/host/brief-cards.ts": 1,
  "server/host/cloud-computer-reset-asks.ts": 1,
  "server/host/event-channel-view.ts": 1,
  "server/host/mcp-share-host.ts": 1,
  "server/host/org-setup-host.ts": 1,
  "server/host/person-mcp-view.ts": 1,
  "server/host/server-connections.ts": 2,
  "server/host/skills-library.ts": 6,
  "server/host/team-messages.ts": 7,
  "server/host/visibility-host.ts": 9,
  "server/identity/internal-route-permissions.ts": 1,
  "server/index.ts": 29,
  "server/inherited-apps.ts": 3,
  "server/new-bot-defaults.ts": 2,
  "server/package-export.ts": 8,
  "server/peer-roster.ts": 5,
  "server/request-auth.ts": 3,
  "server/routes/bot-patch.ts": 5,
  "server/routes/bot-skills.ts": 1,
  "server/routes/bots-create.ts": 5,
  "server/routes/computer-frames.ts": 1,
  "server/routes/internal-mcp.ts": 1,
  "server/routes/share.ts": 14,
  "server/routes/team-context.ts": 11,
  "server/routes/teams.ts": 1,
  "server/section-context.ts": 26,
  "server/self-help.ts": 6,
  "server/setup-suggestions.ts": 10,
  "server/share-github-repo.ts": 2,
  "server/share.ts": 12,
  "server/skill-burger/runs.ts": 1,
  "server/skill-library.ts": 1,
  "server/store.ts": 21,
  "server/system-prompt.ts": 2,
  "server/team-library.ts": 4,
  "server/team-memory.ts": 2,
  "server/team-mentions.ts": 21,
  "server/team-setup-requests.ts": 7,
  "server/unit-access.ts": 2,
  "server/unit-context.ts": 2,
  "server/usage-ledger.ts": 1,
  "server/user-errors.ts": 33,
  "shared/bot-order.ts": 1,
  "shared/department-mention.ts": 31,
  "shared/departments.ts": 1,
  "shared/everyone-mention.ts": 1,
  "shared/package-format.ts": 9,
  "shared/person-only-mention.ts": 4,
  "shared/settings-places.ts": 1,
  "shared/share-details.ts": 2,
  "shared/share-folder.ts": 11,
  "shared/team-backup.ts": 1,
  "src/components/ActivitySection.tsx": 1,
  "src/components/CanvasComputers.tsx": 6,
  "src/components/Composer.tsx": 3,
  "src/components/DefaultGroupRow.tsx": 1,
  "src/components/MentionMenu.tsx": 1,
  "src/components/ModelPicker.tsx": 1,
  "src/components/ModelPickerBusyMenu.tsx": 1,
  "src/components/PinnedCircleThreads.tsx": 2,
  "src/components/PluginsPanel.tsx": 7,
  "src/components/RoomTextMessage.tsx": 2,
  "src/components/SetupOffer.tsx": 2,
  "src/components/ShareTemplateDialog.tsx": 18,
  "src/components/Sidebar.tsx": 17,
  "src/components/SidebarAttentionPanel.tsx": 2,
  "src/components/SidebarBotDrag.tsx": 15,
  "src/components/SidebarBotMenu.tsx": 5,
  "src/components/SidebarFooter.tsx": 2,
  "src/components/SidebarNewRoomPanel.tsx": 1,
  "src/components/SidebarPinnedArea.tsx": 1,
  "src/components/SidebarProfileMenu.tsx": 1,
  "src/components/SidebarRecentConversations.tsx": 1,
  "src/components/SidebarRoomDrag.tsx": 2,
  "src/components/SidebarSectionHeader.tsx": 14,
  "src/components/SidebarSections.tsx": 2,
  "src/components/SidebarTeamMenu.tsx": 4,
  "src/components/TeamCanvas.tsx": 12,
  "src/components/TeamLibraryPanel.tsx": 1,
  // Moved out of TeamMapPage.tsx: the General context keeps the route name until it is renamed (F9).
  "src/components/TeamMapPage.tsx": 3,
  "src/components/TeamMemoryDialog.tsx": 1,
  "src/components/TemplateCard.tsx": 3,
  "src/components/TriggersPage.tsx": 2,
  "src/components/automations/NewAutomation.tsx": 2,
  "src/components/automations/paused-by-all.ts": 1,
  "src/components/bot-access/ShareBotDialog.tsx": 20,
  "src/components/bot-panel/panel-link.ts": 1,
  "src/components/bot-settings/ModelSection.tsx": 10,
  "src/components/bot-settings/OverviewSection.tsx": 2,
  "src/components/bot-settings/PersonAccessSection.tsx": 2,
  "src/components/bot-settings/useBotOverview.tsx": 2,
  "src/components/bot-settings/useBotSettingsDerived.ts": 1,
  "src/components/devices/DeviceRows.tsx": 1,
  "src/components/inbox/InboxPanel.tsx": 1,
  "src/components/inbox/MyWorkList.tsx": 2,
  "src/components/keys/KeysPage.tsx": 6,
  "src/components/keys/key-catalog.ts": 13,
  "src/components/published-apps/LocalAppsSection.tsx": 1,
  "src/components/published-apps/PublishedAppsPage.tsx": 1,
  "src/components/routines/ResultsDestination.tsx": 17,
  "src/components/routines/RoutineList.tsx": 1,
  "src/components/settings/SettingsNav.tsx": 8,
  "src/components/settings/StorageView.tsx": 2,
  "src/components/settings/pages/DataPages.tsx": 1,
  "src/components/settings/settings-index.ts": 21,
  "src/components/settings/settings-places.ts": 3,
  "src/components/sidebar-preview.ts": 1,
  "src/components/usage/UsageInsights.tsx": 1,
  "src/identity-preview.tsx": 1,
  "src/identity/GroupMemory.tsx": 1,
  "src/identity/GroupRoom.tsx": 1,
  "src/identity/GroupSkills.tsx": 1,
  "src/identity/GroupTemplate.tsx": 1,
  "src/lib/bot-overview-text.ts": 2,
  "src/lib/can-chat.ts": 1,
  "src/lib/create-configured-bot.ts": 1,
  "src/lib/cross-dept-handoff.ts": 4,
  "src/lib/default-bot.ts": 1,
  "src/lib/department-filter.ts": 3,
  "src/lib/dmzbot-landing.ts": 2,
  "src/lib/folder-read.ts": 13,
  "src/lib/group-routing.ts": 5,
  "src/lib/map-computers.ts": 2,
  "src/lib/mentions.ts": 9,
  "src/lib/new-bot.ts": 13,
  "src/lib/place-view.ts": 1,
  "src/lib/sidebar-bot-drop.ts": 7,
  "src/lib/sidebar-layout.ts": 7,
  "src/lib/team-bulk-settings.ts": 1,
  "src/lib/team-canvas-computers.ts": 2,
  "src/lib/team-catalog.ts": 2,
  "src/lib/team-work-queue.ts": 8,
  "src/lib/template-share.ts": 5,
  "src/lib/use-connect-link.ts": 1,
  "src/lib/use-manages-bot.ts": 1,
  "src/locales/en.json": 97,
  "src/state/config-status.ts": 2,
  "src/state/room-frames.ts": 3,
  "src/state/store.tsx": 17,
  "src/state/team-people.ts": 2,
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
