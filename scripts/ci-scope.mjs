import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CODE, importGraph } from "./ci-import-graph.mjs";

// The ci.yml jobs a pull request runs only when its change can affect them;
// `static` and the `CI` gate always run. Besides these job ids a scope's checks
// name the vitest job's parts: "linux-tests", "host-tests" (Windows, and macOS
// where the event runs it), and the subsets in VITEST_SUBSETS.
export const SELECTABLE_JOBS = [
  "build", "vitest", "behavior-evals", "packaged-server", "cloudflared-linux-arm64",
  "ui-smoke", "browser-identity", "browser-driver", "bot-box", "database-load",
];

// What a server change can affect.
const SERVER_CHECKS = [
  "build", "linux-tests", "host-tests", "behavior-evals", "packaged-server",
  "ui-smoke", "browser-identity", "browser-driver", "bot-box",
];
const EVERY_CHECK = [...SERVER_CHECKS, "cloudflared-linux-arm64", "database-load"];

/** What a pull request's change in each area can affect. */
export const AREA_CHECKS = {
  docs: ["docs-tests"],
  locales: ["build", "locale-tests"],
  // A renderer change runs the renderer's tests (the "web-tests" subset) on two shards, not the whole Linux suite.
  web: ["build", "web-tests", "ui-smoke"],
  // English and the language loader every test's setup runs: the server's lines and its tests read them too.
  "web-shared": ["build", "linux-tests", "ui-smoke"],
  // A test runs in the shards and in any job that names it (JOB_TESTS), nowhere else: no other code loads a test file.
  "script-tests": ["linux-tests", "host-tests"],
  server: SERVER_CHECKS,
  // The announcements file and its pictures: static validates them (scripts/check-announcements.mjs), and nothing else
  // reads them but the server's bundled copy, which that check covers.
  announcements: [],
  everything: EVERY_CHECK,
};

/** Tests outside src/ and scripts/ that load a renderer file (beyond SRC_OUTSIDE_RENDERER) or read one by its
 * path; with them in "web-tests", a renderer change runs every test that can see it. */
export const RENDERER_TESTS_ELSEWHERE = [
  "server/identity/team-backup-config.e2e.test.ts",
  "server/identity/backup-connections.e2e.test.ts",
  "server/identity/assembling-team.e2e.test.ts",
  "server/identity/studio-links.e2e.test.ts",
  "server/identity/account-gone.e2e.test.ts",
  "server/identity/studio-history.e2e.test.ts",
  "server/identity/stored-limits.e2e.test.ts",
  "server/identity/team-setup-connections.e2e.test.ts",
  "server/identity/create-closed.e2e.test.ts",
  "server/messenger-answer-ended.e2e.test.ts",
  "server/messenger-group-forget.e2e.test.ts",
  "server/messenger-group-proof.e2e.test.ts",
  "server/messenger-telegram-groups-off.e2e.test.ts",
  "server/messenger-whatsapp-official.e2e.test.ts",
  "server/messenger-trigger-group.e2e.test.ts",
  "server/messenger-whatsapp-groups-off.e2e.test.ts",
  "server/identity/never-wider.e2e.test.ts",
  "server/identity/audit-without-values.e2e.test.ts",
  "server/identity/manager-floor.e2e.test.ts",
  "server/identity/connections-only-close.e2e.test.ts",
  "server/identity/new-bot-closed.e2e.test.ts",
  "server/identity/refusal-read-by-web.e2e.test.ts",
  "server/identity/bot-app-choices.e2e.test.ts",
  "server/identity/template-limits.e2e.test.ts",
  "server/app-settings/places.test.ts",
  "server/identity/shared-bot-always-allow.e2e.test.ts",
  "server/identity/limits-audited.e2e.test.ts",
  "server/app-settings/server-network.e2e.test.ts", "server/app-settings/server-audit.e2e.test.ts",
  "server/app-settings/server-profile.e2e.test.ts", "server/app-settings/server-secret.e2e.test.ts",
  "server/automation-mandate.e2e.test.ts",
  "server/public-links.e2e.test.ts",
  "server/bot-box/turn-bearer.linux.test.ts",
  "server/bot-box/test-box-hook.test.ts",
  "server/browser/chrome/host-setup.test.ts",
  "server/built-in-instances.test.ts",
  "server/cancelled-turn.e2e.test.ts",
  "server/data-quota.e2e.test.ts",
  "server/server-backup-alert.e2e.test.ts",
  "server/skill-curator.e2e.test.ts",
  "server/data/per-layer.e2e.test.ts",
  "server/data/sql-file-access.e2e.test.ts",
  "server/drafts.test.ts",
  "server/edge-health.e2e.test.ts",
  "server/email/email-people.e2e.test.ts",
  "server/agent-links/agent-links-apps.e2e.test.ts", "server/agent-links/agent-links-automations.e2e.test.ts", "server/agent-links/agent-links-notes.e2e.test.ts", "server/agent-links/agent-links-story-a.e2e.test.ts",
  "server/agent-links/agent-links-story-b.e2e.test.ts", "server/agent-links/agent-links-story-c.e2e.test.ts", "server/agent-links/agent-links.e2e.test.ts",
  "server/email/send-approval.e2e.test.ts",
  "server/host/memory-stop-sent-mail.e2e.test.ts",
  "server/host/automation-check-outside-get.e2e.test.ts",
  "server/identity/agent-authority.e2e.test.ts",
  "server/identity/agent-denials.e2e.test.ts",
  "server/no-other-instance.e2e.test.ts",
  "server/identity/agent-network.e2e.test.ts",
  "server/identity/external-agents.e2e.test.ts",
  "server/identity/org.e2e.test.ts", "server/identity/org-journeys.e2e.test.ts",
  "server/identity/sidebar-folders.e2e.test.ts",
  "server/identity/unit-room.e2e.test.ts",
  "server/identity/org-backup.e2e.test.ts", "server/identity/org-context.e2e.test.ts", "server/identity/org-defaults.e2e.test.ts",
  "server/identity/org-power.e2e.test.ts", "server/identity/org-access.e2e.test.ts",
  "server/identity/group-memory.e2e.test.ts", "server/identity/group-pause.e2e.test.ts", "server/identity/group-template.e2e.test.ts",
  "server/identity/team-apply-groups.e2e.test.ts",
  "server/identity/group-skills.e2e.test.ts",
  "server/identity/own-language.e2e.test.ts",
  "server/identity/approval-floor.e2e.test.ts",
  "server/identity/floor-joiner.e2e.test.ts",
  "server/email/email-prestart.e2e.test.ts",
  "server/own-apps-prestart.e2e.test.ts",
  "server/bot-capabilities.e2e.test.ts",
  "server/capability-profiles-access.e2e.test.ts",
  "server/conversation-capabilities-prestart.e2e.test.ts",
  "server/host/room-engine-person-change.e2e.test.ts",
  "server/memory-read-only.linux.test.ts",
  "server/host/session-bearer.e2e.test.ts",
  "server/host/subject-audience.e2e.test.ts",
  "server/browser/subject-tabs.linux.test.ts",
  "server/turn-auth-internal.e2e.test.ts",
  "server/forgotten-per-person.e2e.test.ts",
  "server/memory-history.e2e.test.ts", "server/memory-outside.e2e.test.ts",
  "server/identity/manager-opens-conversation.e2e.test.ts",
  "server/memory-upkeep-access.e2e.test.ts",
  "server/identity/auth-sessions.e2e.test.ts",
  "server/identity/automation-chat.e2e.test.ts",
  "server/identity/custom-thread-by-chat.e2e.test.ts",
  "server/identity/admin-activity-who.e2e.test.ts",
  "server/identity/event-socket.e2e.test.ts",
  "server/identity/model-switch-approval.e2e.test.ts",
  "server/identity/model-and-paused-room.e2e.test.ts",
  "server/identity/thread-targets.e2e.test.ts",
  "server/identity/visibility-rooms.e2e.test.ts",
  "server/identity/deleted-bot-audit.e2e.test.ts",
  "server/identity/boot-schedules.e2e.test.ts",
  "server/identity/scheduled-calls-readers.e2e.test.ts",
  "server/identity/automation-others-list.e2e.test.ts",
  "server/identity/automation-others-notices.e2e.test.ts",
  "server/identity/automation-others-webhooks.e2e.test.ts",
  "server/identity/first-message.e2e.test.ts",
  "server/identity/coordinator-tools.e2e.test.ts",
  "server/identity/born-connections.e2e.test.ts",
  "server/identity/connection-asks.e2e.test.ts",
  "server/identity/own-chief-retry.e2e.test.ts",
  "server/identity/own-dmzbot-acted.e2e.test.ts",
  "server/identity/own-dmzbot-incidents.e2e.test.ts",
  "server/identity/routine-author-list.e2e.test.ts",
  "server/identity/browser-view-control.e2e.test.ts",
  "server/identity/internal-addresses.e2e.test.ts",
  "server/identity/webhook-permission.e2e.test.ts",
  "server/identity/trigger-target-permission.e2e.test.ts",
  "server/identity/routine-script-own-origin.e2e.test.ts",
  "server/identity/data-internal-address.e2e.test.ts",
  "server/memory-room-member.e2e.test.ts",
  "server/post-to-room-reader.e2e.test.ts",
  "server/room-coordination-reader.e2e.test.ts",
  "server/identity/automation-authorship.e2e.test.ts",
  "server/identity/authorization.e2e.test.ts",
  "server/identity/deleted-conversations.e2e.test.ts",
  "server/identity/department-chief.e2e.test.ts",
  "server/identity/live-call-bot-deleted.e2e.test.ts",
  "server/identity/engine-prestart-people.e2e.test.ts",
  "server/identity/fixture-port-taken.e2e.test.ts",
  "server/identity/rooms-per-person.e2e.test.ts",
  "server/identity/custom-approval.e2e.test.ts",
  "server/identity/admin-activity.e2e.test.ts",
  "server/identity/card-answerers.e2e.test.ts",
  "server/identity/limit-resume.e2e.test.ts", "server/identity/activity-decisions.e2e.test.ts",
  "server/identity/limit-resume.e2e.test.ts", "server/identity/personal-mcp.e2e.test.ts", "server/identity/personal-always-allow.e2e.test.ts", "server/identity/activity-decisions.e2e.test.ts",
  "server/identity/visibility-filters.e2e.test.ts",
  "server/identity/internal-routes-bot-limits.e2e.test.ts",
  "server/identity/internal-routes.e2e.test.ts",
  "server/identity/learned-facts.e2e.test.ts",
  "server/identity/lists-parity.e2e.test.ts",
  "server/identity/owner-turn-tools.e2e.test.ts",
  "server/identity/own-brief.e2e.test.ts",
  "server/read-and-draft-fence.e2e.test.ts",
  "server/identity/own-routine-accounts.e2e.test.ts",
  "server/identity/own-routine-mailbox.e2e.test.ts",
  "server/identity/own-dmzbot-reach.e2e.test.ts",
  "server/identity/own-dmzbot-notifications.e2e.test.ts",
  "server/identity/notices-in-the-room.e2e.test.ts",
  "server/identity/own-dmzbot.e2e.test.ts",
  "server/identity/github-per-person.e2e.test.ts",
  "server/identity/own-name.e2e.test.ts",
  "server/identity/person-name.e2e.test.ts",
  "server/identity/personal-connections.e2e.test.ts", "server/identity/personal-connections-use.e2e.test.ts",
  "server/identity/per-person.e2e.test.ts",
  "server/identity/room-authorship.e2e.test.ts",
  "server/identity/room-start-failure.e2e.test.ts",
  "server/identity/routine-failure-author.e2e.test.ts",
  "server/identity/routine-room-author.e2e.test.ts",
  "server/identity/setup-import.e2e.test.ts",
  "server/identity/spend-warning.e2e.test.ts",
  "server/identity/delete-own-bot.e2e.test.ts",
  "server/identity/skills-for-all-bots.e2e.test.ts",
  "server/identity/skills-for-all-bots.e2e.test.ts", "server/identity/owner-configures-by-chat.e2e.test.ts",
  "server/identity/owner-configures.e2e.test.ts",
  "server/identity/upload-session.e2e.test.ts",
  "server/identity/voice-per-person.e2e.test.ts",
  "server/identity/computer-mount.e2e.test.ts",
  "server/identity/vault-per-person.e2e.test.ts",
  "server/identity/login-per-person.e2e.test.ts",
  "server/index.test.ts",
  "server/memory-layer-upkeep.e2e.test.ts",
  "server/model-providers-docs.test.ts",
  "server/task-timeline.test.ts",
  "server/thread-notes-person.e2e.test.ts",
  "server/thread-page-frames.e2e.test.ts",
  "server/email-card.e2e.test.ts",
  "server/event-channel-cycle.e2e.test.ts",
  "server/event-channel-group-owner.e2e.test.ts",
  "server/event-channel-group.e2e.test.ts",
  "server/event-channel-routes.e2e.test.ts",
  "server/event-channel-tool.e2e.test.ts",
  "server/event-channel-wake.e2e.test.ts",
  "server/identity/chief-other-persons-bot.e2e.test.ts",
  "server/identity/server-mode.e2e.test.ts",
  "server/mcp-sign-in-card.e2e.test.ts",
  "server/app-settings/server-preferences.e2e.test.ts",
  "server/identity/admin-activity-more.e2e.test.ts",
  "server/identity/bot-authored-activity.e2e.test.ts",
  "server/identity/bot-config-parity.e2e.test.ts",
  "server/identity/bot-connections.e2e.test.ts",
  "server/identity/package-needs.e2e.test.ts",
  "server/identity/bot-models.e2e.test.ts",
  "server/identity/bot-copy.e2e.test.ts",
  "server/identity/unreleased-by-patch.e2e.test.ts",
  "server/identity/bot-config-seen.e2e.test.ts",
  "server/identity/bot-config-ways-out.e2e.test.ts",
  "server/identity/bot-operators.e2e.test.ts",
  "server/identity/setup-card-readers.e2e.test.ts",
  "server/identity/studio-focus.e2e.test.ts",
  "server/identity/studio-marks.e2e.test.ts",
  "server/identity/studio-live.e2e.test.ts",
  "server/identity/studio-operations.e2e.test.ts",
  "server/identity/studio-parity.e2e.test.ts",
  "server/identity/studio-read-reach.e2e.test.ts",
  "server/identity/studio-read-work.e2e.test.ts",
  "server/identity/studio-tool-origins.e2e.test.ts",
  "server/identity/studio-tool.e2e.test.ts",
  "server/identity/unit-work.e2e.test.ts",
  "server/handed-work-restart.e2e.test.ts",
  "server/messenger-blocks.e2e.test.ts",
  "server/cut-messengers.e2e.test.ts",
  "server/send-twice.e2e.test.ts",
  "server/messenger-contact.e2e.test.ts",
  "server/messenger-transfer.e2e.test.ts",
  "server/messenger-files.e2e.test.ts",
  "server/messenger-automation.e2e.test.ts",
  "server/messenger-asks.e2e.test.ts",
  "server/messenger-person.e2e.test.ts",
  "server/messenger-telegram-routes.e2e.test.ts",
  "server/messenger-telegram.e2e.test.ts",
  "server/messenger-whatsapp.e2e.test.ts",
  "server/messenger-group-discard.e2e.test.ts",
  "server/messenger-group-find.e2e.test.ts",
  "server/messenger-notify.e2e.test.ts",
  "server/messenger-order.e2e.test.ts",
  "server/messenger-starts.e2e.test.ts",
  "server/messenger-template.e2e.test.ts",
  "server/messenger-operator.e2e.test.ts",
  "server/messengers.e2e.test.ts",
  "server/work-lines/procedure.e2e.test.ts",
  "server/work-lines-access.e2e.test.ts",
  "server/work-lines-actions.e2e.test.ts",
  "server/work-lines-front.e2e.test.ts",
  "server/work-lines-idle.e2e.test.ts",
  "server/messenger-telegram-groups.e2e.test.ts",
  "server/messenger-group-moves.e2e.test.ts",
  "server/messenger-group-turn.e2e.test.ts",
  "server/messenger-outside-skills.e2e.test.ts",
  "server/messenger-group-acts.e2e.test.ts",
  "server/messenger-group-deleted.e2e.test.ts",
  "server/messenger-group-expiry.e2e.test.ts",
  "server/messenger-groups.e2e.test.ts",
  "server/messenger-trigger.e2e.test.ts",
  "server/messenger-triggers.e2e.test.ts", "server/messenger-triggers-group.e2e.test.ts", "server/messenger-triggers-killed.e2e.test.ts", "server/messenger-triggers-telegram.e2e.test.ts", "server/messenger-triggers-whatsapp.e2e.test.ts", "server/messenger-triggers-whatsapp-down.e2e.test.ts",
  "server/mandate-yes-once.e2e.test.ts",
  "server/demands-board.e2e.test.ts",
  "server/demands-prompt.e2e.test.ts",
  "server/demands-restart.e2e.test.ts",
  "server/demands-rerun.e2e.test.ts",
  "server/demands-follow-up.e2e.test.ts",
  "server/demands.e2e.test.ts",
  "server/demands-escalation.e2e.test.ts",
  "server/demands-commitments.e2e.test.ts",
  "server/demands-one-clock.e2e.test.ts",
  "server/demands-group.e2e.test.ts",
  "server/demands-lead-engine.e2e.test.ts",
  "server/person-arrival.e2e.test.ts",
  "server/work-lines-handed-on.e2e.test.ts",
  "server/work-lines.e2e.test.ts",
];

/** The vitest files a pull request runs on Linux when it runs no full Linux
 * shards, as vitest filters. Locale tests: every test that reads a translation
 * other than English (the renderer's files take about nine minutes in one
 * process), with the node tests, and the server's tests of its lines in other
 * languages (they load server/server-line-packs.ts). Docs tests: every test that
 * reads the docs. */
export const VITEST_SUBSETS = {
  "locale-tests": {
    part: "locale tests",
    files: [
      "src/",
      "scripts/generate-locale.test.mjs",
      "scripts/testing/bot-access-two-people.e2e.test.ts",
      "scripts/testing/bot-tools-ui.e2e.test.ts",
      "scripts/testing/key-readback.e2e.test.ts",
      "scripts/testing/secret-card-descriptions.test.ts",
      "scripts/testing/upstream-ref-ratchet.test.ts",
      "server/host/brief-words.test.ts",
      "server/host/connection-asks.test.ts",
      "server/host/connection-notice.test.ts",
      "server/host/commitments-host.test.ts",
      "server/email/send-hold.test.ts",
      "server/host/messenger-group-asks.test.ts",
      "server/host/messenger-group-host.test.ts",
      "server/host/messenger-group-notices.test.ts",
      "server/host/messenger-group-turns.test.ts",
      "server/messengers/group-operations.test.ts",
      "server/org-setup-requests.test.ts",
      "server/parked-cards.e2e.test.ts",
      "scripts/server-locale-plugin.test.ts",
      "server/server-lines.test.ts",
      "server/host/devs-reports.test.ts",
      "server/automation-reports.test.ts",
      "server/incidents.test.ts",
      "server/routes/server-company-mcp-sign-in.test.ts",
      "server/routes/server-personal-mcp-sign-in.test.ts",
      "server/routine-run-card.test.ts",
      "server/routine-held-reasons.test.ts",
      "server/host/team-notices-retry.test.ts",
      "server/connector-card-text.test.ts",
      "server/host/secret-cards.test.ts",
      "server/notify.test.ts",
      "server/room-lines.test.ts",
      "server/post-to-room.test.ts",
      "server/teammate-lines.test.ts",
      "server/thread-scaling.test.ts",
      "server/chat-notices.test.ts",
      "server/recall-disclosure.test.ts",
      "server/routine-cron-text.test.ts",
      "server/routine-cron-text-zh.test.ts",
      "server/routine-requests.test.ts",
      "server/routine-request-script.test.ts",
      "shared/identity/permissions.test.ts",
      "scripts/ci-workflow.test.ts",
      "scripts/pre-push-check.test.ts",
      "server/host/wait-words.test.ts",
      "server/email/host.test.ts",
      "server/email/inline-images.test.ts",
      "server/host/outside-lineage.test.ts",
      "server/memory-move.test.ts",
      "server/skill-switch.test.ts",
      "server/spend.test.ts",
      "server/host/usage-cap-gate.test.ts",
      "server/host/messenger-asks.test.ts",
      "server/host/messenger-outage.test.ts",
      "server/host/messenger-starts.test.ts",
      "server/identity/unit-work.test.ts",
      "server/messengers/core.guard.test.ts",
      "server/messengers/crash.test.ts",
      "server/messengers/drivers/telegram.test.ts",
      "server/messengers/operations.test.ts",
      "server/messengers/outbox.test.ts",
      "server/messengers/starts.test.ts",
      "server/messengers/stop.test.ts",
      "server/routes/studio.test.ts",
      "server/studio/changes.test.ts",
      "server/studio/choice-operations.test.ts",
      "server/studio/connection-operations.test.ts",
      "server/studio/history.test.ts",
      "server/studio/impact.test.ts",
      "server/studio/resource-operations.test.ts",
    ],
    shards: 2,
    nodeTests: true,
  },
  "web-tests": {
    part: "renderer tests",
    files: [
      "src/",
      // Tests under scripts/: about a minute on Linux in all, and some read the renderer's files.
      "scripts/",
      // Tests elsewhere that load a renderer file or read one (ci-scope.test.ts holds this list to the repository).
      ...RENDERER_TESTS_ELSEWHERE,
      // The journeys in a real browser against a vite build (server/*.ui.e2e.test.ts); they skip unless a browser is named.
      ".ui.e2e.test.",
    ],
    shards: 2,
    nodeTests: true,
  },
  "docs-tests": {
    part: "docs tests",
    files: ["scripts/testing/analytics-docs.test.ts", "server/model-providers-docs.test.ts", "src/locales/vocabulary.test.ts"],
    shards: 1,
    nodeTests: false,
  },
};

/** Renderer files that also run outside the renderer: the server imports
 * them, or the sealed app frame test bundles them. ci-scope.test.ts holds this
 * equal to the import graph. The language packs are left out, though the
 * server reads their "server." lines: a change to English runs every Linux test,
 * and one to another language runs every test that reads it (the locale tests). */
export const SRC_OUTSIDE_RENDERER = [
  "src/components/app/app-frame-host.ts",
  "src/lib/citations.ts",
  "src/lib/composer-attachments.ts",
  "src/lib/peer-message.ts",
  "src/lib/random-uuid.ts",
  "src/lib/receipts.ts",
  "src/lib/relay-server.ts",
];

/** Renderer files every test loads through vite.config.ts's setupFiles (src/testing/all-locales.ts), with English, which
 * the server's lines and many tests outside the renderer read. */
export const WEB_SHARED = ["src/locales/en.json", "src/locales/index.ts", "src/testing/all-locales.ts"];

export const DOCS = /^(?:[^/]+\.md|docs\/.+\.md|\.github\/FUNDING\.yml)$/;

// The first matching rule names a path's area; a path no rule names can affect
// anything. English is the source every test reads, so en.json is web.
const AREAS = [
  [DOCS, "docs"],
  [/^(?:apps\/)?docs\//, "docs"],
  [/^scripts\/.+\.test\.[cm]?[jt]sx?$/, "script-tests"],
  [/^src\/locales\/(?:(?!en\.json$)[^/]+\.json|[^/]+\.test\.ts)$/, "locales"],
  [/^(?:src|public)\/|^index\.html$|^[^/]+-preview\.html$/, "web"],
  [/^(?:server|shared|packages\/phone-protocol|evals|skills|deploy)\/|^(?:Dockerfile|\.dockerignore)$/, "server"],
  [/^announcements\//, "announcements"],
];

export function areaOf(file) {
  if (typeof file !== "string" || /\p{Cc}/u.test(file) || file.split("/").some((part) => !part || part === "." || part === "..")) {
    return "everything";
  }
  if (SRC_OUTSIDE_RENDERER.includes(file)) return "server";
  if (WEB_SHARED.includes(file)) return "web-shared";
  return AREAS.find(([pattern]) => pattern.test(file))?.[1] ?? "everything";
}

export const FULL_SCOPE = { areas: ["everything"], checks: [...EVERY_CHECK].sort() };

/** A push to main and a merge group: the build, every test file on Linux and the Windows shards and every x64 Linux
 * check but the database load, whose downloads could turn main red (docs/ci.md). The macOS shards and the ARM installer
 * run in the full lane only: nightly, manual runs and the release lane. */
export const MAIN_SCOPE = {
  areas: ["main"],
  checks: [
    "behavior-evals", "bot-box", "browser-driver", "browser-identity", "build", "host-tests", "linux-tests",
    "packaged-server", "ui-smoke",
  ],
};

/** A push whose commit already passed the CI gate in the merge queue: nothing more to run beyond the static checks. */
export const QUEUED_SCOPE = { areas: ["tested in the merge queue"], checks: [] };

/** The test files each of these jobs runs, as its vitest filters in ci.yml (ci-scope.test.ts holds them equal). A change
 * to one of them selects its job whatever its area. */
export const JOB_TESTS = {
  "ui-smoke": [
    "scripts/testing/control-dmz-ui.e2e.test.ts", "scripts/testing/bot-tools-ui.e2e.test.ts", "scripts/testing/thinking-timer-ui.e2e.test.ts",
    "scripts/testing/team-share-ui.e2e.test.ts", "scripts/testing/browser-evidence.e2e.test.ts",
    "scripts/testing/browser-fill.e2e.test.ts", "scripts/testing/browser-input.e2e.test.ts", "scripts/testing/rich-table-composer-ui.e2e.test.ts",
    "scripts/testing/computer-panel-focus-ui.e2e.test.ts", "scripts/testing/mobile-code-blocks-ui.e2e.test.ts",
    "scripts/testing/inline-page-height-ui.e2e.test.ts", "scripts/testing/room-pages-ui.e2e.test.ts", "scripts/testing/room-feed-ui.e2e.test.ts",
    "scripts/testing/automations-journey.ui.e2e.test.ts", "scripts/testing/bot-draft-visibility-ui.e2e.test.ts", "scripts/testing/new-bot-limits-ui.e2e.test.ts", "scripts/testing/browser-script.e2e.test.ts",
    "scripts/testing/cline-ui.e2e.test.ts", "scripts/testing/cloud-preview.e2e.test.ts", "scripts/testing/cron-routines-ui.e2e.test.ts",
    "scripts/testing/dictation.e2e.test.ts", "scripts/testing/direct-coordination-ui.e2e.test.ts", 
    "scripts/testing/new-group-chat-ui.e2e.test.ts", "scripts/testing/page-point-highlight-ui.e2e.test.ts", "scripts/testing/published-apps-ui.e2e.test.ts",
    "scripts/testing/reply-focus-ui.e2e.test.ts", "scripts/testing/routine-run-feedback-ui.e2e.test.ts",
    "scripts/testing/studio-ui.e2e.test.ts", "scripts/testing/studio-config-ui.e2e.test.ts",
    "scripts/testing/studio-people-ui.e2e.test.ts", "scripts/testing/studio-channels-ui.e2e.test.ts",
    "scripts/testing/studio-events-ui.e2e.test.ts",
    "scripts/testing/team-canvas-ui.e2e.test.ts", "scripts/testing/team-computers-ui.e2e.test.ts",
    "scripts/testing/team-lifecycle-ui.e2e.test.ts", "scripts/testing/team-map-computers-ui.e2e.test.ts", "scripts/testing/team-map-everyone-ui.e2e.test.ts",
    "scripts/testing/team-template-ui.e2e.test.ts", "scripts/testing/tool-selection-ui.e2e.test.ts", "scripts/testing/trust-controls-ui.e2e.test.ts",
    "scripts/testing/usage-details-ui.e2e.test.ts", "scripts/testing/web-app-ui.e2e.test.ts", 
    "server/browser/saved-login.e2e.test.ts", "server/browser/sign-in-code.e2e.test.ts",
    "scripts/testing/app-frame-sealed-ui.e2e.test.ts",
    "scripts/testing/sidebar-attention-ui.e2e.test.ts",
    "scripts/testing/model-switch-ui.e2e.test.ts",
    "scripts/testing/delete-pending-approval-ui.e2e.test.ts",
    "scripts/testing/app-frame-shell-ui.e2e.test.ts",
  ],
  "browser-identity": ["server/browser/cdp/s4-identity.e2e.test.ts", "server/browser/passkey-wall.e2e.test.ts"],
  "browser-driver": [
    "server/browser/cdp/s4-", "server/browser/checklist.e2e", "server/browser/passkey-wall.e2e", "server/browser/viewers/viewers.e2e",
    "server/browser/viewers/stream-v2.e2e", "server/browser/desktop/desktop.e2e",
  ],
  "behavior-evals": ["evals/"],
  // The suites that need a real bubblewrap box, which the vitest shards have no bwrap for and skip.
  "bot-box": [
    "server/bot-box/server-mode-box.linux.test.ts", "server/bot-box/command-line-paths.linux.test.ts", "server/bot-box/hardlink.linux.test.ts", "server/bot-box/codex-folder.linux.test.ts", "server/bot-box/turn-bearer.linux.test.ts",
    "server/bot-box/retained-upload.linux.test.ts", "server/bot-box/self-check.linux.test.ts", "server/bot-box/sign-in-masks.linux.test.ts",
    "server/bot-box/tool-caches.linux.test.ts", "server/browser/chrome/launch.linux.test.ts", "server/bot-box/credential-ratchet.linux.test.ts",
    "server/bot-box/fixed-blocks.linux.test.ts", "server/bot-box/proxy-tools.linux.test.ts", "server/bot-box/node-proxy.linux.test.ts", "server/drivers/claude-keepwarm-box.linux.test.ts", "server/box-attachments.linux.test.ts",
    "server/drivers/antigravity-staging.linux.test.ts", "server/drivers/antigravity-box.linux.test.ts", "server/engine-homes/box.linux.test.ts",
    "server/host/team-box-scope.linux.test.ts",
    "server/host/subject-box.linux.test.ts",
    "server/browser/subject-tabs.linux.test.ts",
    "server/memory-read-only.linux.test.ts",
    "server/provider-broker-boxed.linux.test.ts", "server/provider-refused.linux.test.ts",
  ],
  // The tests that need DuckDB's real extensions, and the ones that need a real Postgres and MySQL: they skip in the shards.
  "database-load": ["server/data/database-servers.test.ts", "server/data/database-load.test.ts", "server/data/sql-file-access.test.ts"],
};

/** Jobs a change selects by its path alone, beside the files in JOB_TESTS: no area names them. */
export const JOB_PATHS = { "database-load": ["server/data/"] };

/** Jobs a change selects only when it touches a file the job's tests load (`reach`, from the import graph), not for any
 * server change. The browser driver loads about a fifth of the server. Browser identity and the evals start the server
 * (scripts/control-dmz.ts, evals/live/live-server.ts), so the graph reaches nearly all of it; they skip only the rest.
 * The other jobs that run on a server change (the packaged app, the open-source edition, the
 * renderer smoke) start the whole server. */
export const IMPORT_SCOPED_JOBS = {
  // `docker build --target runtime`: the runtime stage copies nothing from the repository but these.
  "browser-driver": { paths: ["Dockerfile", ".dockerignore"] },
  "browser-identity": { paths: [] },
  // `pnpm eval` and the evals' own config and tsconfig live under evals/. The job typechecks evals/ (tsc -p
  // evals/tsconfig.json, which nothing else runs), so it follows type-only imports too; the bundled skills are read from
  // skills/ when the server starts (server/skill-library.ts).
  "behavior-evals": { paths: ["evals/", "skills/"], types: true },
};

/** Every test's setup (vite.config.ts, evals/vitest.config.ts). */
const TEST_SETUP = ["server/testing/setup.ts", "src/testing/all-locales.ts"];

/** Whether a changed file can affect each import-scoped job, from the repository at `root` and its file list. A job
 * whose test files cannot be found (a partial checkout) is reached by every file. */
export function jobReach(root, trackedFiles) {
  const graphs = { loads: importGraph(root), types: importGraph(root, { types: true }) };
  const tests = trackedFiles.filter((file) => /\.test\.[cm]?[jt]sx?$/.test(file));
  return Object.fromEntries(Object.entries(IMPORT_SCOPED_JOBS).map(([job, { paths, types = false }]) => {
    const entries = JOB_TESTS[job].flatMap((filter) => (filter.endsWith("/") ? trackedFiles : tests).filter((file) => file.includes(filter)));
    if (entries.length === 0) return [job, () => true];
    const loaded = new Set(graphs[types ? "types" : "loads"].closure([...entries, ...TEST_SETUP]));
    // A file the code reads by its path rather than imports: anything but code beside a file the job loads.
    const folders = new Set([...loaded].map((file) => dirname(file)));
    return [job, (file) => loaded.has(file) || (!CODE.test(file) && folders.has(dirname(file)))
      || paths.some((path) => (path.endsWith("/") ? file.startsWith(path) : file === path))];
  }));
}

/** A pull request's areas and the checks they select, from its changed files. With `reach` (jobReach), an import-scoped
 * job runs only when a changed file reaches it. */
export function selectCiScope(files, { reach } = {}) {
  const areas = Array.isArray(files) && files.length > 0 ? [...new Set(files.map(areaOf))].sort() : ["everything"];
  if (areas.includes("everything")) return FULL_SCOPE;
  const checks = new Set(areas.flatMap((area) => AREA_CHECKS[area]));
  if (reach) for (const job of Object.keys(IMPORT_SCOPED_JOBS)) if (checks.has(job) && !files.some((file) => reach[job](file))) checks.delete(job);
  // Both subsets read the whole renderer: together they run the Linux shards once instead.
  if (checks.has("web-tests") && checks.has("locale-tests")) {
    checks.delete("web-tests");
    checks.delete("locale-tests");
    checks.add("linux-tests");
  }
  for (const [job, filters] of Object.entries(JOB_TESTS)) {
    if (files.some((file) => filters.some((filter) => (filter.endsWith("/") ? file.startsWith(filter) : file.startsWith(filter) && /\.test\.[cm]?[jt]sx?$/.test(file))))) checks.add(job);
  }
  for (const [job, paths] of Object.entries(JOB_PATHS)) if (files.some((file) => paths.some((path) => file.startsWith(path)))) checks.add(job);
  return { areas, checks: [...checks].sort() };
}

/** The pull request label that runs every check a pull request can run, whatever it changes. */
export const FULL_CI_LABEL = "full-ci";

/** A draft runs the static checks only, until it is marked ready for review (which starts CI again) or labelled. */
export const DRAFT_SCOPE = { areas: ["draft"], checks: [] };

/** The pull request label that runs the Windows jobs whatever the change. */
export const WINDOWS_LABEL = "windows";

/** Paths whose change can break Windows first: Windows by name (outside .github/, whose other workflows the Windows
 * jobs never run), the dependencies, the scripts that build the app, and what decides how the Windows shards run.
 * A package.json without a lockfile change runs Windows on main; a changed line of Windows code still runs it here
 * (WINDOWS_TEXT). */
export const WINDOWS_PATH = new RegExp([
  String.raw`^(?!\.github/)(?:.*[/._-])?(?:win|win32|win64|windows|nsis|powershell|pwsh)(?:[/._-]|$)`,
  String.raw`\.(?:ps1|psm1|psd1|cmd|bat|exe|msi|nsh|nsi)$`,
  String.raw`^third_party/`,
  String.raw`^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.gitattributes|vite\.config\.ts)$`,
  String.raw`^\.github/workflows/ci\.yml$|^scripts/ci-scope\.mjs$`,
  String.raw`^scripts/testing/(?:host-e2e\.ts|duration-sequencer\.ts|vitest-shard-weights\.json|ci-retry-[^/]+)$|^server/testing/host-timeout\.ts$`,
  String.raw`^scripts/(?:build|bundle|package|stage)[^/]*$`,
].join("|"), "i");

/** Code that behaves differently on Windows: its platform name, path module, shells, executables and environment
 * variables, Node's Windows-only spawn options and its CI runner. The word "Windows" or "PowerShell" in prose (a
 * comment, a message a person reads) is not code, and the line's comments are left out before this is matched
 * (codeOfLine). */
export const WINDOWS_TEXT = new RegExp([
  String.raw`\bwin32\b|\bwindows-latest\b|\bpowershell\b|\bpwsh\b|\bcmd\.exe\b|\.exe\b|\bpath\.win32\b`,
  String.raw`\b(?:USERPROFILE|LOCALAPPDATA|APPDATA|PATHEXT|ComSpec)\b|\bwindows(?:Hide|VerbatimArguments)\b`,
].join("|"));

const SLASH_COMMENTS = /\.(?:[cm]?[jt]sx?|css|rs|go|swift|kt)$/i;
const HASH_COMMENTS = /(?:\.(?:ya?ml|sh|bash|py|toml|rb)|(?:^|\/)(?:Dockerfile|\.gitattributes|\.npmrc|\.dockerignore))$/i;

/** A changed line's code with its comments left out, from the file it is in: nothing for a line that is a comment,
 * else what comes before a comment at its end. */
export function codeOfLine(text, file = "") {
  if (SLASH_COMMENTS.test(file)) {
    const code = text.replace(/\/\*.*?\*\//g, "");
    return /^\s*(?:\/\/|\/\*|\*)/.test(code) ? "" : code.replace(/(?:^|\s)\/\/.*$/, "");
  }
  if (HASH_COMMENTS.test(file)) return /^\s*#/.test(text) ? "" : text.replace(/\s#.*$/, "");
  return text;
}

/** Why a pull request runs the Windows jobs, or null when nothing in it is Windows-sensitive: its label, a path above,
 * an e2e file the Windows shards also run (`hostE2e`), or a changed line in `lines` (`git diff -U0` of its code). */
export function windowsReason({ files, labels = [], hostE2e = [], lines = () => [] }) {
  if (labels.includes(WINDOWS_LABEL)) return `the "${WINDOWS_LABEL}" label`;
  const file = files.find((path) => WINDOWS_PATH.test(path) || hostE2e.includes(path));
  if (file) return file;
  let changed;
  try {
    changed = lines();
  } catch (error) {
    return `a change whose lines could not be read (${error.message})`;
  }
  // `git diff` names each file before its lines; a line is read as code of that file.
  let inFile = "";
  const line = changed.find((text) => {
    const header = /^diff --git a\/.* b\/(.+)$/.exec(text) ?? /^\+\+\+ b\/(.+)$/.exec(text);
    if (header) inFile = header[1];
    return /^[+-](?![+-]{2} )/.test(text) && WINDOWS_TEXT.test(codeOfLine(text.slice(1), inFile));
  });
  return line ? `the changed line ${JSON.stringify(line.slice(0, 80))}` : null;
}

/** True when two package.json texts differ only in the top-level "version"
 * (the release bump, prepare-release.yml). Anything else that changed, a
 * reordered key included, or text that is not a JSON object, is false. */
export function versionOnlyPackageJson(before, after) {
  let a, b;
  try {
    a = JSON.parse(before);
    b = JSON.parse(after);
  } catch {
    return false;
  }
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isObject(a) || !isObject(b)) return false;
  if (typeof a.version !== "string" || typeof b.version !== "string" || a.version === b.version) return false;
  const { version: _before, ...restBefore } = a;
  const { version: _after, ...restAfter } = b;
  return JSON.stringify(restBefore) === JSON.stringify(restAfter);
}

/** A push's own diff (before..after) needs no runtime jobs when it is docs
 * only or only bumps package.json's version. `show(rev, path)` reads a file. */
export function selectPushScope(files, show) {
  if (!Array.isArray(files) || files.length === 0) return { runtime: true };
  if (files.every((file) => areaOf(file) === "docs" && DOCS.test(file))) return { runtime: false };
  if (files.length === 1 && files[0] === "package.json") {
    try {
      if (versionOnlyPackageJson(show("before", "package.json"), show("after", "package.json"))) return { runtime: false };
    } catch { /* unreadable: run everything */ }
  }
  return { runtime: true };
}

// macOS runners are the scarce ones (five at a time for the whole account),
// and only a couple of test blocks are macOS-only, so a PR runs the suite on
// Linux, and on Windows only when its change can break Windows (windowsReason);
// a push to main and a merge group run Linux and Windows. The full lane adds
// macOS.
export const ALL_OS = ["macos-latest", "ubuntu-latest", "windows-latest"];
export const LINUX_OS = ["ubuntu-latest"];
export const WINDOWS_OS = ["ubuntu-latest", "windows-latest"];

/** Events whose runs test every platform: the nightly run, manual runs and the release lane (a manual run). */
export const FULL_LANE_EVENTS = ["schedule", "workflow_dispatch"];

/** Which lane an event's run is: a pull request's own areas, main's, or every check on every platform. */
export function laneOf(event) {
  if (event === "pull_request") return "pr";
  if (event === "push" || event === "merge_group") return "main";
  return "full";
}

/** The checks that take a macOS runner besides the macOS vitest shards. */
export const MACOS_CHECKS = [];

/** A scope and its platforms with no macOS job: what DmzBot's private repository runs while its CI_MACOS variable is
 * not "on", since GitHub Free bills a macOS minute at about ten Linux minutes (docs/ci.md). */
export function withoutMacos(scope, oses) {
  return {
    scope: { ...scope, checks: scope.checks.filter((check) => !MACOS_CHECKS.includes(check)) },
    oses: oses.filter((os) => os !== "macos-latest"),
  };
}

/** The checks that take a Windows runner besides the Windows vitest shards, packaged server smoke, browser identity and
 * browser driver, which follow the platforms. */
export const WINDOWS_CHECKS = [];

/** A scope and its platforms with no Windows job: what DmzBot's private repository runs while its CI_WINDOWS variable
 * is not "on", since its maintainer verifies Windows on their own Windows machine (docs/changes/pull-requests.md). */
export function withoutWindows(scope, oses) {
  return {
    scope: { ...scope, checks: scope.checks.filter((check) => !WINDOWS_CHECKS.includes(check)) },
    oses: oses.filter((os) => os !== "windows-latest"),
  };
}

// The slowest shard sets the run's length. Windows and macOS run only the e2e files that depend on their OS. A macOS
// shard runs one file at a time: four took 24 minutes each on average in November 2026, and about one in eight hit
// the 30-minute cap, so macOS runs five. The account runs five macOS jobs at a time; the full lane's other macOS jobs
// (the smokes, browser identity and the browser driver) wait for a free one.
export const VITEST_SHARDS = { "macos-latest": 5, "ubuntu-latest": 12, "windows-latest": 8 };

// Test files at once on each platform's runner (DMZ_VITEST_WORKERS, vite.config.ts). A Linux shard mostly waits on real
// servers and fake engines: its 4 vCPU sat 70% idle one file at a time, and four files take a third of the time. A
// Windows shard one file at a time took 9 to 14 minutes (Nov 10 2026) and set the length of every run that has one;
// its runner has 4 vCPU too, so it runs two files at once.
export const VITEST_WORKERS = { "macos-latest": 1, "ubuntu-latest": 4, "windows-latest": 2 };

// A pull request that runs Windows runs it on half the shards, four files at once like a Linux shard on the same
// 4 vCPU: eight shards of two cost about 122 runner-minutes (a main push on Dec 6 2026), 15 of them setting up. Main,
// merge groups and the full lane keep eight shards of two.
export const PR_VITEST_SHARDS = { "windows-latest": 4 };
export const PR_VITEST_WORKERS = { "windows-latest": 4 };

/** ci.yml's vitest matrix: every shard of every selected platform, and which e2e files that platform runs. A pull
 * request's (`lane` "pr") has fewer Windows shards, and leaves out the test files in `skip` (prDeferredE2e). */
export function vitestMatrix(oses, { lane = "main", skip = [] } = {}) {
  const pr = lane === "pr";
  return {
    include: oses.flatMap((os) => {
      const shards = (pr && PR_VITEST_SHARDS[os]) || VITEST_SHARDS[os];
      return Array.from({ length: shards }, (_, i) => ({
        os, part: `shard ${i + 1}/${shards}`, shard: i + 1, shards, files: "", skip: skip.join(" "),
        e2e: os === "ubuntu-latest" ? "all" : "host", node_tests: i === 0, workers: (pr && PR_VITEST_WORKERS[os]) || VITEST_WORKERS[os],
      }));
    }),
  };
}

/** The e2e files of more than about two minutes on a Linux shard once the slow tests were made faster (the shards of
 * the run that did it, Dec 7 2026), which a pull request runs only when it changes what they exercise (prDeferredE2e),
 * each with the paths it exercises that its imports do not show: the server code it reaches only through the server it
 * starts, and what its fixture wires in. Main, merge groups, the nightly run and the release lane run them always. The
 * slow files that caught a real break on a pull request in December 2026 stay on every one (docs/ci.md):
 * delta-context.e2e, direct-coordination.e2e and context-compaction.e2e. */
export const PR_DEFERRED_E2E = {
  "server/parallel-threads.e2e.test.ts": ["server/auto-vm-claims.ts", "server/host/browser-seats.ts"],
  "server/room-coordination.e2e.test.ts": ["server/runtime/", "server/coordinator.ts"],
  "server/incidents.e2e.test.ts": ["server/routine-recovery.ts"],
  "server/surface-pins.e2e.test.ts": ["server/surface.ts"],
};

/** What every e2e fixture loads to start servers and drive them, and every test's setup: a change there reaches every
 * e2e file alike, and the lighter ones a pull request still runs test it. */
const E2E_HARNESS = ["scripts/control-dmz.ts", ...TEST_SETUP];

/** The deferred e2e files a pull request leaves to main: each one whose own code `files` does not change. Its own code
 * is the test file itself; any file whose name starts with the test's (server/limit-reset.e2e.test.ts: server/limit-resets.ts); the paths listed with it; and what it loads
 * (`graph`, ci-import-graph.mjs), the server it starts not followed (server/index.ts loads nearly all of the server),
 * less what the shared harness loads, with anything but code beside that. */
export function prDeferredE2e(files, graph, deferred = PR_DEFERRED_E2E) {
  const stop = new Set(["server/index.ts"]);
  const harness = new Set(graph.closure(E2E_HARNESS, { stop }));
  const name = (file) => file.split("/").pop();
  return Object.entries(deferred).filter(([test, paths]) => {
    const stem = name(test).replace(/\.e2e\.test\.ts$/, "");
    const own = new Set(graph.closure([test], { stop }).filter((file) => !harness.has(file)));
    const folders = new Set([...own].map((file) => dirname(file)));
    return !files.some((file) => own.has(file) || name(file).startsWith(stem) || paths.some((path) => file.startsWith(path))
      || (!CODE.test(file) && folders.has(dirname(file))));
  }).map(([test]) => test);
}

/** What ci.yml runs for a scope on an event whose suite covers `oses`: the
 * selected job ids and the vitest matrix. */
export function ciOutputs({ checks }, oses, { lane = "main", skip = [] } = {}) {
  const platforms = oses.filter((os) => checks.includes(os === "ubuntu-latest" ? "linux-tests" : "host-tests"));
  const { include } = vitestMatrix(platforms, { lane, skip });
  for (const [check, { part, files, shards, nodeTests }] of Object.entries(VITEST_SUBSETS)) {
    if (platforms.includes("ubuntu-latest") || !checks.includes(check)) continue;
    for (let shard = 1; shard <= shards; shard++) {
      include.push({
        os: "ubuntu-latest", part: shards > 1 ? `${part} ${shard}/${shards}` : part, shard, shards,
        files: files.join(" "), skip: "", e2e: "all", node_tests: nodeTests && shard === 1, workers: VITEST_WORKERS["ubuntu-latest"],
      });
    }
  }
  const jobs = SELECTABLE_JOBS.filter((job) => (job === "vitest" ? include.length > 0 : checks.includes(job)));
  return {
    jobs,
    vitest_os: oses,
    // The packaged server smoke runs on Linux alone: the server mode and its bot box only come up there.
    packaged_server_os: ["ubuntu-latest"],
    // GitHub refuses an empty matrix, so a vitest job its `if` skips keeps the full one.
    vitest_matrix: include.length > 0 ? { include } : vitestMatrix(oses),
  };
}

/** The outputs for a static job that does the Linux work itself (on a Boat VM, `DMZ_CI_LINUX_IN_STATIC`): the Linux
 * vitest entries, behavior evals and the Linux packaged server smoke become `linux_lanes`
 * (scripts/ci-linux-lanes.mjs), and the jobs left with nothing to run drop out of the selection. */
export function moveLinuxIntoStatic(outputs) {
  const vitest = outputs.jobs.includes("vitest") ? outputs.vitest_matrix.include : [];
  const others = vitest.filter((entry) => entry.os !== "ubuntu-latest");
  const packaged = outputs.jobs.includes("packaged-server");
  return {
    ...outputs,
    jobs: outputs.jobs.filter((job) => job !== "behavior-evals" && !(job === "vitest" && others.length === 0) && job !== "packaged-server"),
    // A job that drops out keeps its old matrix: GitHub refuses an empty one, even for a skipped job.
    vitest_matrix: others.length > 0 ? { include: others } : outputs.vitest_matrix,
    linux_lanes: {
      vitest: vitest.filter((entry) => entry.os === "ubuntu-latest"),
      evals: outputs.jobs.includes("behavior-evals"),
      packaged_server: packaged && outputs.packaged_server_os.includes("ubuntu-latest"),
    },
  };
}

const SHA = /^[a-f\d]{40}(?:[a-f\d]{24})?$/i;

const git = (args) => execFileSync("git", args, { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] });

function changedFiles(range) {
  // Disabling rename detection retains both old and new paths, including deletions.
  const diff = git(["diff", "--name-only", "--no-renames", "-z", range, "--"]);
  if (!diff || !diff.endsWith("\0")) throw new Error("Empty or invalid changed-path output");
  return diff.slice(0, -1).split("\0");
}

/** The added and removed lines of a range's code, docs and translations left out. */
function changedCodeLines(range) {
  return execFileSync("git", [
    "diff", "-U0", "--no-renames", "--no-color", "--no-ext-diff", range, "--", ".", ":(exclude)*.md", ":(exclude)docs/**", ":(exclude)src/locales/**",
  ], { encoding: "utf8", timeout: 30_000, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }).split("\n");
}

async function github(path) {
  const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL = "https://api.github.com" } = process.env;
  if (!GH_TOKEN || !GITHUB_REPOSITORY) throw new Error("GH_TOKEN and GITHUB_REPOSITORY are needed to read CI runs");
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, {
    headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} reading ${path.split("?")[0]}`);
  return response.json();
}

const ciRuns = async (sha) => (await github(`/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100`)).workflow_runs;

/** A pull request's labels and draft state as they are now, so a label added, or a draft marked ready, after the push
 * counts when the run is re-run; the event's own when GitHub cannot be read. */
async function pullRequestState(pr) {
  const names = (labels) => (Array.isArray(labels) ? labels : []).map((label) => label?.name).filter((name) => typeof name === "string");
  const fromEvent = { labels: names(pr?.labels), draft: pr?.draft === true };
  if (!Number.isSafeInteger(pr?.number) || !process.env.GH_TOKEN || !process.env.GITHUB_REPOSITORY) return fromEvent;
  try {
    const now = await github(`/pulls/${pr.number}`);
    return { labels: names(now.labels), draft: now.draft === true };
  } catch (error) {
    console.warn(`CI scope: reading the pull request's labels and draft state from its event (${error.message})`);
    return fromEvent;
  }
}

const trackedFiles = () => git(["ls-files", "-z"]).split("\0").filter(Boolean);

/** Did the commit before this push get a green CI run of its own? Main keeps
 * one run going and one waiting, and a push replaces the waiting run: if the
 * previous commit's run was replaced, its changes were never tested, so this
 * push must run main's checks even when its own diff is docs or a version. */
async function previousCommitGreen(sha) {
  return (await ciRuns(sha)).some((run) => ["push", "merge_group", ...FULL_LANE_EVENTS].includes(run.event)
    && run.status === "completed" && run.conclusion === "success");
}

/** Did this exact commit pass the CI gate in the merge queue? The queue lands a merge group's own commit, so its run
 * already tested what this push brings; the gate job is read because the push can come before the run has finished. */
async function passedMergeQueue(sha) {
  for (const run of (await ciRuns(sha)).filter((candidate) => candidate.event === "merge_group")) {
    const { jobs } = await github(`/actions/runs/${run.id}/jobs?per_page=100`);
    if (jobs.some((job) => job.name === "CI" && job.conclusion === "success")) return true;
  }
  return false;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lane = laneOf(process.env.GITHUB_EVENT_NAME);
  let scope = lane === "main" ? MAIN_SCOPE : FULL_SCOPE;
  let vitestOs = lane === "main" ? WINDOWS_OS : ALL_OS;
  let draft = false;
  // Why this run's Windows jobs would run, for the log line that asks for a local Windows check while CI_WINDOWS is off.
  let windowsWhy = lane === "pr" ? "" : `every ${lane} lane run`;
  const windowsOff = process.env.DMZ_CI_WINDOWS === "off";
  // A pull request's slow e2e files that its change does not reach (prDeferredE2e), and its fewer Windows shards: not
  // for the full-ci label.
  let deferred = [];
  let fewerShards = lane === "pr";
  if (lane === "pr") {
    try {
      const { pull_request: pr } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
      const base = pr?.base?.sha;
      const head = pr?.head?.sha;
      if (![base, head].every((sha) => typeof sha === "string" && SHA.test(sha))) {
        throw new Error("Missing or invalid pull request commit SHAs");
      }
      const files = changedFiles(`${base}...${head}`);
      const state = await pullRequestState(pr);
      let reach, graph, tracked;
      try {
        tracked = trackedFiles();
        reach = jobReach(process.cwd(), tracked);
        graph = importGraph(process.cwd());
      } catch (error) {
        console.warn(`CI scope: running every job a change's areas select, because the import graph is unavailable: ${error.message}`);
      }
      scope = selectCiScope(files, { reach });
      vitestOs = LINUX_OS;
      const why = scope.checks.includes("host-tests") && !state.labels.includes(FULL_CI_LABEL) && (!state.draft || windowsOff)
        ? windowsReason({
          files,
          labels: state.labels,
          hostE2e: Object.keys((await import("./testing/host-e2e.ts")).HOST_E2E),
          lines: () => changedCodeLines(`${base}...${head}`),
        })
        : null;
      if (state.labels.includes(FULL_CI_LABEL)) {
        fewerShards = false;
        scope = FULL_SCOPE;
        vitestOs = WINDOWS_OS;
        windowsWhy = `the "${FULL_CI_LABEL}" label`;
        console.log(`CI scope: every check, Linux and Windows, for the "${FULL_CI_LABEL}" label`);
      } else if (state.draft) {
        scope = DRAFT_SCOPE;
        draft = true;
        console.log(`CI scope: a draft runs only these static checks, and CI fails until it is marked ready for review, which runs the checks for ${selectCiScope(files, { reach }).checks.join(", ") || "nothing more"} (or label it "${FULL_CI_LABEL}" and re-run)`);
        if (why) console.log(`CI scope: no Windows job will run once it is ready, because the CI_WINDOWS repository variable is not on: verify Windows locally (${why})`);
      } else if (scope.checks.includes("host-tests")) {
        if (why) vitestOs = WINDOWS_OS;
        if (why) windowsWhy = why;
        console.log(why ? `CI scope: Windows runs for ${why}`
          : `CI scope: nothing here can break Windows first, so its jobs wait for main (label the PR "${WINDOWS_LABEL}" and re-run to run them)`);
      }
      // A change that selects every check (FULL_SCOPE) runs every file too.
      if (graph && !scope.areas.includes("everything") && !state.draft) {
        // A file renamed or removed since the list was made is not left out of anything.
        deferred = prDeferredE2e(files, graph).filter((file) => tracked.includes(file));
        if (deferred.length > 0) console.log(`CI scope: ${deferred.length} slow e2e file(s) this change does not reach run on main, not here (label the PR "${FULL_CI_LABEL}" to run them): ${deferred.join(" ")}`);
      }
    } catch (error) {
      fewerShards = false;
      deferred = [];
      console.warn(`CI scope: using all checks because the pull request diff is unavailable: ${error.message}`);
    }
  } else if (process.env.GITHUB_EVENT_NAME === "push") {
    // A push to main is scoped by its own commits; the release gate counts only a run of every platform's shards as tested.
    try {
      const { before, after } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
      if (![before, after].every((sha) => typeof sha === "string" && SHA.test(sha)) || /^0+$/.test(before)) {
        throw new Error("Missing or invalid push commit SHAs");
      }
      const revs = { before, after };
      const selected = selectPushScope(changedFiles(`${before}..${after}`), (rev, path) => git(["show", `${revs[rev]}:${path}`]));
      if (await passedMergeQueue(after)) {
        scope = QUEUED_SCOPE;
      } else if (!selected.runtime && !(await previousCommitGreen(before))) {
        console.warn(`CI scope: using main's checks because ${before} has no green CI run of its own`);
      } else if (!selected.runtime) {
        scope = { areas: ["docs or version only"], checks: ["build"] };
      }
    } catch (error) {
      console.warn(`CI scope: using main's checks because the push diff or its CI is unavailable: ${error.message}`);
    }
  }
  if (windowsOff && vitestOs.includes("windows-latest")) {
    ({ scope, oses: vitestOs } = withoutWindows(scope, vitestOs));
    console.log(`CI scope: no Windows job, because the CI_WINDOWS repository variable is not on: verify Windows locally (${windowsWhy})`);
  }
  if (process.env.DMZ_CI_MACOS === "off") {
    ({ scope, oses: vitestOs } = withoutMacos(scope, vitestOs));
    console.log("CI scope: no macOS job, because the CI_MACOS repository variable is not on");
  }
  const linuxInStatic = process.env.DMZ_CI_LINUX_IN_STATIC === "true";
  const options = fewerShards ? { lane, skip: deferred } : {};
  const outputs = linuxInStatic ? moveLinuxIntoStatic(ciOutputs(scope, vitestOs, options)) : ciOutputs(scope, vitestOs, options);
  console.log(`CI scope: ${scope.areas.join(", ")} -> ${outputs.jobs.join(", ") || "static checks only"}`);
  if (linuxInStatic) {
    const { vitest, evals, packaged_server: packaged } = outputs.linux_lanes;
    console.log(`CI scope: this job runs ${vitest.length} Linux vitest lane(s)${evals ? ", behavior evals" : ""}${packaged ? ", the packaged server smoke" : ""}`);
  }
  // The gate fails a draft's run: its green would stay on the commit after the draft is marked ready, until that run's
  // gate reports, and the pull request could merge on the static checks alone.
  if (draft) outputs.draft = true;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    Object.entries(outputs).map(([key, value]) => `${key}=${typeof value === "boolean" ? value : JSON.stringify(value)}\n`).join(""),
  );
}
