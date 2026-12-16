// The test files that still start a server in local mode (2026-12-14-26, step 2). The list only goes down: a new file
// that starts a server does it with `serverMode: true` (launchVerificationServer, launchRestartableServer,
// useIndexServer) or through startIdentityServer, and a file that moved to server mode, or is gone, leaves the list.
//
// The list is written by this file, never by hand:
//   DMZ_FIXTURE_RATCHET_WRITE=1 pnpm exec vitest run scripts/testing/fixture-mode-ratchet.test.ts
// rewrites STILL_LOCAL to what `startsLocalServer` finds in the tracked test files, and MIXED_LOCAL to the files in server
// mode that still launch a local server, with how many (`localLaunches`); the diff is the review. MIXED_LOCAL only goes
// down too, and step 4b empties it. A launch that says no mode, in a file that counts as moved, escapes both lists.
//
// What counts as starting a server is the inventory's rule, by call site rather than by mention: a call of one of the
// launchers, or a spawn of node on the server's entry (`server/index.ts`, `dist-server/index.js`), on `serve` or on
// `launch`. A file that starts one some other way (an entry in a variable, a preview script) escapes the count. A file
// counts as moved once it says `serverMode: true`, calls startIdentityServer or sets `DMZ_MODE: "server"`.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const SELF = new URL(import.meta.url);

const LAUNCHER = /\b(?:launchVerificationServer|launchRestartableServer|useIndexServer|launchOwnHomeFixture|launchUi|verificationServerArgs)\(/;
const SPAWN = /spawn(?:Sync)?\(\s*process\.execPath\s*,\s*\[[^\]]*?(?:["'/]index\.ts["']|server\/index\.ts|dist-server\/index\.js|["'](?:serve|launch)["'])/;
const SERVER_MODE = /serverMode:\s*true|\bstartIdentityServer\(|DMZ_MODE:\s*["']server["']/;

const startsServer = (source: string): boolean => LAUNCHER.test(source) || SPAWN.test(source);

/** Whether a test file's source starts a server, and none of it in server mode. */
export function startsLocalServer(source: string): boolean {
  return startsServer(source) && !SERVER_MODE.test(source);
}

const withoutComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** How many local servers a file that also runs in server mode still asks for. */
export function localLaunches(source: string): number {
  return startsServer(source) && SERVER_MODE.test(source) ? (withoutComments(source).match(/serverMode:\s*false/g) ?? []).length : 0;
}

/** The entries of `now` whose file `list` does not name, or names with a lower count. */
export function grownMixed(list: readonly string[], now: readonly string[]): string[] {
  const split = (entry: string): [string, number] => [entry.slice(0, entry.lastIndexOf(": ")), Number(entry.slice(entry.lastIndexOf(": ") + 2))];
  const allowed = new Map(list.map(split));
  return now.filter((entry) => { const [file, count] = split(entry); return count > (allowed.get(file) ?? 0); });
}

function trackedTests(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    // This file's own examples name the launchers; it starts nothing.
    .split("\0").filter((file) => /\.test\.(?:ts|tsx|mts|mjs|js)$/.test(file) && file !== "scripts/testing/fixture-mode-ratchet.test.ts");
}

function stillLocalNow(): string[] {
  return trackedTests().filter((file) => startsLocalServer(readFileSync(new URL(file, ROOT), "utf8"))).sort();
}

function mixedLocalNow(): string[] {
  return trackedTests().flatMap((file) => {
    const count = localLaunches(readFileSync(new URL(file, ROOT), "utf8"));
    return count ? [`${file}: ${count}`] : [];
  }).sort();
}

// prettier-ignore
const STILL_LOCAL: readonly string[] = [
  "companion/test/proxy.test.ts",
  "scripts/testing/automations-journey.ui.e2e.test.ts",
  "scripts/testing/bot-draft-visibility-ui.e2e.test.ts",
  "scripts/testing/bot-tools-ui.e2e.test.ts",
  "scripts/testing/browser-evidence.e2e.test.ts",
  "scripts/testing/browser-input.e2e.test.ts",
  "scripts/testing/cline-ui.e2e.test.ts",
  "scripts/testing/cloud-preview.e2e.test.ts",
  "scripts/testing/computer-panel-focus-ui.e2e.test.ts",
  "scripts/testing/control-dmz-ui.e2e.test.ts",
  "scripts/testing/cron-routines-ui.e2e.test.ts",
  "scripts/testing/dictation.e2e.test.ts",
  "scripts/testing/direct-coordination-ui.e2e.test.ts",
  "scripts/testing/included-hosting-ui.e2e.test.ts",
  "scripts/testing/inline-page-height-ui.e2e.test.ts",
  "scripts/testing/key-readback.e2e.test.ts",
  "scripts/testing/mobile-code-blocks-ui.e2e.test.ts",
  "scripts/testing/new-group-chat-ui.e2e.test.ts",
  "scripts/testing/org-library-ui.e2e.test.ts",
  "scripts/testing/page-point-highlight-ui.e2e.test.ts",
  "scripts/testing/published-apps-ui.e2e.test.ts",
  "scripts/testing/reply-focus-ui.e2e.test.ts",
  "scripts/testing/rich-table-composer-ui.e2e.test.ts",
  "scripts/testing/room-feed-ui.e2e.test.ts",
  "scripts/testing/room-pages-ui.e2e.test.ts",
  "scripts/testing/routine-run-feedback-ui.e2e.test.ts",
  "scripts/testing/slack-management-ui.e2e.test.ts",
  "scripts/testing/team-access-ui.e2e.test.ts",
  "scripts/testing/team-canvas-ui.e2e.test.ts",
  "scripts/testing/team-computers-fixture.test.ts",
  "scripts/testing/team-lifecycle-ui.e2e.test.ts",
  "scripts/testing/team-map-everyone-ui.e2e.test.ts",
  "scripts/testing/team-share-ui.e2e.test.ts",
  "scripts/testing/team-template-ui.e2e.test.ts",
  "scripts/testing/thinking-timer-ui.e2e.test.ts",
  "scripts/testing/tool-selection-ui.e2e.test.ts",
  "scripts/testing/trust-controls-ui.e2e.test.ts",
  "scripts/testing/usage-details-ui.e2e.test.ts",
  "scripts/testing/web-app-ui.e2e.test.ts",
  "scripts/testing/workspace-backup-ui.e2e.test.ts",
  "server/acp-context-reports.e2e.test.ts",
  "server/acp-memory-model.e2e.test.ts",
  "server/acp-recovery.e2e.test.ts",
  "server/acp-shutdown.e2e.test.ts",
  "server/active-routines-context.e2e.test.ts",
  "server/admin-activity.e2e.test.ts",
  "server/agents-bridge.e2e.test.ts",
  "server/antigravity-account-api.test.ts",
  "server/antigravity-auth-blip.e2e.test.ts",
  "server/app-settings.e2e.test.ts",
  "server/attachments-startup.test.ts",
  "server/automatic-recovery.e2e.test.ts",
  "server/automation-reports.e2e.test.ts",
  "server/automations-lifecycle.e2e.test.ts",
  "server/boot-readiness.e2e.test.ts",
  "server/bot-api-as-owner.e2e.test.ts",
  "server/bot-api.e2e.test.ts",
  "server/bot-continuity.e2e.test.ts",
  "server/bot-deletion-write-failure.e2e.test.ts",
  "server/bot-link-own.e2e.test.ts",
  "server/bot-link-servers.e2e.test.ts",
  "server/bot-link.e2e.test.ts",
  "server/bot-move-places.e2e.test.ts",
  "server/bot-pause.e2e.test.ts",
  "server/bot-projects-api.test.ts",
  "server/bot-thread-frames.e2e.test.ts",
  "server/bot-usage.e2e.test.ts",
  "server/bot-visibility.e2e.test.ts",
  "server/bot-wire-privacy.e2e.test.ts",
  "server/bots-save-crash.e2e.test.ts",
  "server/branching.test.ts",
  "server/browser-codex-path.integration.test.ts",
  "server/browser-live-routes.test.ts",
  "server/browser-shutdown.e2e.test.ts",
  "server/bulk-delete-tasks.e2e.test.ts",
  "server/burst/burst.e2e.test.ts",
  "server/cache-keepwarm-stopped.e2e.test.ts",
  "server/cache-keepwarm-waits.e2e.test.ts",
  "server/cancelled-turn.e2e.test.ts",
  "server/card-answerers.e2e.test.ts",
  "server/chat-apps-mcp.e2e.test.ts",
  "server/chat-apps.e2e.test.ts",
  "server/chat-followups-restart.test.ts",
  "server/chat-pages.e2e.test.ts",
  "server/chat-widgets.e2e.test.ts",
  "server/chatgpt-plan-api.test.ts",
  "server/chatgpt-plan-migration.e2e.test.ts",
  "server/check-backs.e2e.test.ts",
  "server/check-work-restart.e2e.test.ts",
  "server/check-work.e2e.test.ts",
  "server/checked-handoff.e2e.test.ts",
  "server/chief-level-delegation.e2e.test.ts",
  "server/chief-level-every-hop.e2e.test.ts",
  "server/chief-rooms.e2e.test.ts",
  "server/chief-shared-department-bot.e2e.test.ts",
  "server/claude-account-api.test.ts",
  "server/claude-haiku.e2e.test.ts",
  "server/claude-subagent-chat.e2e.test.ts",
  "server/claude-subagents.e2e.test.ts",
  "server/claude-turn-failures.e2e.test.ts",
  "server/cli-login.e2e.test.ts",
  "server/cli-probe-env.test.ts",
  "server/cli-service-trust.e2e.test.ts",
  "server/cli-stop.e2e.test.ts",
  "server/cli.test.ts",
  "server/cline-engine.e2e.test.ts",
  "server/cloud-computer-auto-sleep.e2e.test.ts",
  "server/cloud-computer-lazy.e2e.test.ts",
  "server/cloud-computer-slow-start.e2e.test.ts",
  "server/codex-review.e2e.test.ts",
  "server/codex-room-history.e2e.test.ts",
  "server/command-allowlist.e2e.test.ts",
  "server/comms.test.ts",
  "server/computer-engine-removal.e2e.test.ts",
  "server/computer-take-control.e2e.test.ts",
  "server/config-reload.e2e.test.ts",
  "server/connected-app-tools.e2e.test.ts",
  "server/context-breakdown.e2e.test.ts",
  "server/context-compaction.e2e.test.ts",
  "server/control-dmz.test.ts",
  "server/coordinated-request-replay.e2e.test.ts",
  "server/coordinator-restart-report.e2e.test.ts",
  "server/copilot-engine.e2e.test.ts",
  "server/create-bot-model.e2e.test.ts",
  "server/crossed-handoffs.e2e.test.ts",
  "server/custom-acp-models.e2e.test.ts",
  "server/data-format.test.ts",
  "server/data/data.e2e.test.ts",
  "server/data/histogram-grouping.e2e.test.ts",
  "server/data/load-working-folder.e2e.test.ts",
  "server/data/temporary-tables.e2e.test.ts",
  "server/decider-rooms.e2e.test.ts",
  "server/decision-log-wiring.test.ts",
  "server/deepseek-variants.e2e.test.ts",
  "server/default-bot.e2e.test.ts",
  "server/delete-leaves-children.e2e.test.ts",
  "server/delta-context.e2e.test.ts",
  "server/department-wall.e2e.test.ts",
  "server/desktop-computer.e2e.test.ts",
  "server/desktop-updates.e2e.test.ts",
  "server/digest-control.e2e.test.ts",
  "server/digest.e2e.test.ts",
  "server/direct-coordination.e2e.test.ts",
  "server/direct-screen-settlement-api.test.ts",
  "server/doctor/doctor.e2e.test.ts",
  "server/email-connector.e2e.test.ts",
  "server/email-draft-card.e2e.test.ts",
  "server/email-signin.test.ts",
  "server/engine-images.e2e.test.ts",
  "server/engine-limits.e2e.test.ts",
  "server/engine-prestart-opened.e2e.test.ts",
  "server/engine-status-reads.e2e.test.ts",
  "server/engine-status-seed.e2e.test.ts",
  "server/external-runtime-timeout.e2e.test.ts",
  "server/external-runtime.e2e.test.ts",
  "server/first-message-prestart.e2e.test.ts",
  "server/first-reply-rescue.e2e.test.ts",
  "server/first-snapshot-cursor.e2e.test.ts",
  "server/folder-pages.e2e.test.ts",
  "server/fork-api.e2e.test.ts",
  "server/fresh-start.e2e.test.ts",
  "server/full-access-default.e2e.test.ts",
  "server/full-access-workflows.e2e.test.ts",
  "server/grok-sign-in-api.test.ts",
  "server/group-goal-run-one-on-one.e2e.test.ts",
  "server/group-goal-run.e2e.test.ts",
  "server/group-goal-wait-cap.e2e.test.ts",
  "server/group-local-vm.e2e.test.ts",
  "server/group-thread-usage.e2e.test.ts",
  "server/guarded-messages-api.test.ts",
  "server/handed-waits.e2e.test.ts",
  "server/handoff-files.e2e.test.ts",
  "server/handoff-in-my-folder.e2e.test.ts",
  "server/handoff-status.e2e.test.ts",
  "server/handoff-stop.e2e.test.ts",
  "server/handoff-wake.e2e.test.ts",
  "server/headless-cli.e2e.test.ts",
  "server/headless-export-filenames.e2e.test.ts",
  "server/headless/connect-existing-file.e2e.test.ts",
  "server/headless/login.e2e.test.ts",
  "server/held-unread.e2e.test.ts",
  "server/helper-model.e2e.test.ts",
  "server/hooks.e2e.test.ts",
  "server/host-lazy-claim.e2e.test.ts",
  "server/host/engine-session-sweep.e2e.test.ts",
  "server/host/thread-log-sweep.e2e.test.ts",
  "server/hosted-desktop.e2e.test.ts",
  "server/hosted-workspace-refused.test.ts",
  "server/image-generation.e2e.test.ts",
  "server/image-route.e2e.test.ts",
  "server/incidents.e2e.test.ts",
  "server/independent-threads-api.test.ts",
  "server/instance-icons.e2e.test.ts",
  "server/key-rejected.e2e.test.ts",
  "server/late-question-source.e2e.test.ts",
  "server/late-question-today.e2e.test.ts",
  "server/legacy-migration.test.ts",
  "server/limit-handoff.e2e.test.ts",
  "server/limit-reset.e2e.test.ts",
  "server/live-approval.e2e.test.ts",
  "server/live-azure-access.e2e.test.ts",
  "server/live-call.e2e.test.ts",
  "server/live-config-auth.e2e.test.ts",
  "server/local-apps.e2e.test.ts",
  "server/long-running-chief.e2e.test.ts",
  "server/loop-guard.e2e.test.ts",
  "server/main-thread.e2e.test.ts",
  "server/mascot-face-color.e2e.test.ts",
  "server/mcp-cards.e2e.test.ts",
  "server/mcp-own-servers.e2e.test.ts",
  "server/mcp-restart.e2e.test.ts",
  "server/mcp-selection.e2e.test.ts",
  "server/mcp-sign-in-card.e2e.test.ts",
  "server/media-router.e2e.test.ts",
  "server/memory-capture-restart.e2e.test.ts",
  "server/memory-evidence-repeat.e2e.test.ts",
  "server/memory-layer.e2e.test.ts",
  "server/memory-order.e2e.test.ts",
  "server/memory-room-capture.e2e.test.ts",
  "server/memory-room-prompt.e2e.test.ts",
  "server/memory-routes.test.ts",
  "server/message-search.e2e.test.ts",
  "server/mistral-key-flow.test.ts",
  "server/model-variant-return.e2e.test.ts",
  "server/native-replay.e2e.test.ts",
  "server/new-bot-defaults.e2e.test.ts",
  "server/no-dmz-cards.e2e.test.ts",
  "server/notification-read.e2e.test.ts",
  "server/notification-routing.e2e.test.ts",
  "server/notification-wiring.test.ts",
  "server/onboarding-model-default.e2e.test.ts",
  "server/openai-boat.e2e.test.ts",
  "server/openai-compat-reasoning.e2e.test.ts",
  "server/openai-compat-vm.e2e.test.ts",
  "server/openai-prefix.e2e.test.ts",
  "server/openai-tools.e2e.test.ts",
  "server/opencode-copilot-efforts.e2e.test.ts",
  "server/opencode-variants.e2e.test.ts",
  "server/org-library.e2e.test.ts",
  "server/own-file-reads.e2e.test.ts",
  "server/own-home.e2e.test.ts",
  "server/own-mcp-http.e2e.test.ts",
  "server/paired-thread-targets-api.test.ts",
  "server/parallel-threads.e2e.test.ts",
  "server/parent-port.e2e.test.ts",
  "server/parked-cards.e2e.test.ts",
  "server/pause-all.e2e.test.ts",
  "server/peer-limit-resend.e2e.test.ts",
  "server/people-invite.test.ts",
  "server/perf/setup-steps.e2e.test.ts",
  "server/person-first.e2e.test.ts",
  "server/person-names.e2e.test.ts",
  "server/person-only-answers.e2e.test.ts",
  "server/person-stop.e2e.test.ts",
  "server/person-waits.e2e.test.ts",
  "server/phone-claim.e2e.test.ts",
  "server/phone-shared-vm.e2e.test.ts",
  "server/phone-standalone-keys.test.ts",
  "server/phones-member-routine.e2e.test.ts",
  "server/phones.e2e.test.ts",
  "server/place-move-back.e2e.test.ts",
  "server/place-move.e2e.test.ts",
  "server/place-view.e2e.test.ts",
  "server/places-elsewhere.e2e.test.ts",
  "server/places/place-new-bot.e2e.test.ts",
  "server/places/place-servers.e2e.test.ts",
  "server/portable-hermes.e2e.test.ts",
  "server/post-to-room.test.ts",
  "server/postiz.e2e.test.ts",
  "server/prepared-threads.e2e.test.ts",
  "server/presets.e2e.test.ts",
  "server/proactive-routines.e2e.test.ts",
  "server/profile-card-lifecycle.e2e.test.ts",
  "server/prompt-cache-prefix.e2e.test.ts",
  "server/provider-error-digest.e2e.test.ts",
  "server/provider-key-flow.test.ts",
  "server/published-pages.e2e.test.ts",
  "server/question-card-typed-line.e2e.test.ts",
  "server/quota-switch.e2e.test.ts",
  "server/reactions.e2e.test.ts",
  "server/recent-work.e2e.test.ts",
  "server/registry-c2-env.e2e.test.ts",
  "server/registry-c2-start.e2e.test.ts",
  "server/remembered-stop.e2e.test.ts",
  "server/remote-sessions.test.ts",
  "server/replay-tool-history.e2e.test.ts",
  "server/reply-behaviour.e2e.test.ts",
  "server/request-auth.e2e.test.ts",
  "server/respond-replay.e2e.test.ts",
  "server/room-bot-close.e2e.test.ts",
  "server/room-chat-wait.e2e.test.ts",
  "server/room-context.e2e.test.ts",
  "server/room-coordination.e2e.test.ts",
  "server/room-holds.e2e.test.ts",
  "server/room-limit-takeover.e2e.test.ts",
  "server/room-mention-skills.e2e.test.ts",
  "server/room-missing-folder.e2e.test.ts",
  "server/room-pages-point.e2e.test.ts",
  "server/room-parallel-threads.e2e.test.ts",
  "server/room-question-tasks.e2e.test.ts",
  "server/room-queue.e2e.test.ts",
  "server/room-quoted-replies.e2e.test.ts",
  "server/room-recovery.e2e.test.ts",
  "server/room-restart-hold.e2e.test.ts",
  "server/room-roots.e2e.test.ts",
  "server/room-sessions.e2e.test.ts",
  "server/room-steer-addressee.e2e.test.ts",
  "server/room-stop-id.e2e.test.ts",
  "server/room-turns-per-member.e2e.test.ts",
  "server/routes/bot-memory.test.ts",
  "server/routes/config-browser-proxy.test.ts",
  "server/routine-continuity.e2e.test.ts",
  "server/routine-cron.e2e.test.ts",
  "server/routine-delegation.e2e.test.ts",
  "server/routine-model.e2e.test.ts",
  "server/routine-recovery.e2e.test.ts",
  "server/routine-results.e2e.test.ts",
  "server/routine-run-broadcast.e2e.test.ts",
  "server/routine-same-conversation.e2e.test.ts",
  "server/routine-unanswered-wait.e2e.test.ts",
  "server/routine-unattended-approval.e2e.test.ts",
  "server/routines-startup.test.ts",
  "server/runtime-coordination.e2e.test.ts",
  "server/runtime-paths.e2e.test.ts",
  "server/runtime-roots.e2e.test.ts",
  "server/safety-floor.e2e.test.ts",
  "server/saved-login.e2e.test.ts",
  "server/self-help.e2e.test.ts",
  "server/self-hosted-lent-pc.e2e.test.ts",
  "server/self-hosted-speaker-labels.e2e.test.ts",
  "server/self-threads.e2e.test.ts",
  "server/server-writes.e2e.test.ts",
  "server/session-credentials.e2e.test.ts",
  "server/setup-connect-card.e2e.test.ts",
  "server/setup-import.e2e.test.ts",
  "server/setup-recovered.e2e.test.ts",
  "server/share.e2e.test.ts",
  "server/shared-computers.e2e.test.ts",
  "server/shared-computers.gate.test.ts",
  "server/shared-user-profile.e2e.test.ts",
  "server/side-question.e2e.test.ts",
  "server/sign-in-code.e2e.test.ts",
  "server/sign-in-request.e2e.test.ts",
  "server/sign-in-resume-antigravity.e2e.test.ts",
  "server/sign-in-resume.e2e.test.ts",
  "server/skill-commands.e2e.test.ts",
  "server/skill-review.e2e.test.ts",
  "server/skills-for-all-bots.e2e.test.ts",
  "server/skills-library-api.test.ts",
  "server/skills-library-config.e2e.test.ts",
  "server/speech-generation.e2e.test.ts",
  "server/spend-cap-api.test.ts",
  "server/spend-cap-goal.e2e.test.ts",
  "server/start-thread-routing.e2e.test.ts",
  "server/steer-e2e.test.ts",
  "server/steer-queue.test.ts",
  "server/steer-unattended.e2e.test.ts",
  "server/stop-stops-helpers.e2e.test.ts",
  "server/surface-pins.e2e.test.ts",
  "server/tailnet-listener.e2e.test.ts",
  "server/talk-server.e2e.test.ts",
  "server/task-cwd-api.test.ts",
  "server/task-select.test.ts",
  "server/team-lifecycle.e2e.test.ts",
  "server/team-map-api.test.ts",
  "server/team-memory-integrity.e2e.test.ts",
  "server/team-package-skills.e2e.test.ts",
  "server/team-setup.e2e.test.ts",
  "server/teammate-follow-ups.e2e.test.ts",
  "server/teammate-skills.e2e.test.ts",
  "server/tested-ai.e2e.test.ts",
  "server/themes.tool.e2e.test.ts",
  "server/themes.ui.e2e.test.ts",
  "server/thread-archive.test.ts",
  "server/thread-aware-bots.e2e.test.ts",
  "server/thread-capacity-api.test.ts",
  "server/thread-folder-settings.e2e.test.ts",
  "server/thread-link.test.ts",
  "server/thread-memory.e2e.test.ts",
  "server/thread-model-follow.e2e.test.ts",
  "server/thread-only-model-pick.e2e.test.ts",
  "server/thread-page-frames.e2e.test.ts",
  "server/thread-pages.e2e.test.ts",
  "server/thread-search-short-terms.e2e.test.ts",
  "server/thread-snooze.test.ts",
  "server/thread-title-auto.e2e.test.ts",
  "server/thread-title-regenerate.e2e.test.ts",
  "server/tool-groups.e2e.test.ts",
  "server/tool-permission-audit.e2e.test.ts",
  "server/tool-results.e2e.test.ts",
  "server/tool-scope.e2e.test.ts",
  "server/tool-stall.e2e.test.ts",
  "server/tool-turn-cleanup.e2e.test.ts",
  "server/transcript-fence-export.e2e.test.ts",
  "server/trigger-instructions.e2e.test.ts",
  "server/triggers.e2e.test.ts",
  "server/trust-controls.e2e.test.ts",
  "server/turn-clock.e2e.test.ts",
  "server/turn-effort.e2e.test.ts",
  "server/two-places.e2e.test.ts",
  "server/unattended-turn-limits.e2e.test.ts",
  "server/usage-attribution.e2e.test.ts",
  "server/usage-caps.e2e.test.ts",
  "server/usage-ledger-api.test.ts",
  "server/usage-traces.e2e.test.ts",
  "server/verification-fixture.e2e.test.ts",
  "server/video-generation.e2e.test.ts",
  "server/voice-notes-chat.e2e.test.ts",
  "server/voice-notes-loop-guard.e2e.test.ts",
  "server/voice-notes.e2e.test.ts",
  "server/vps-routing.test.ts",
  "server/waits.e2e.test.ts",
  "server/warm-summary.e2e.test.ts",
  "server/webhook-address.e2e.test.ts",
  "server/webhook-post-thread.e2e.test.ts",
  "server/webhook-restart.e2e.test.ts",
  "server/webhook-room-post.e2e.test.ts",
  "server/workspace-backup-workflow.test.ts",
  "server/x-research.e2e.test.ts",
  "server/zip-short-reads.e2e.test.ts",
];

/** "file: n" of each file that runs in server mode and still launches n local servers. */
// prettier-ignore
const MIXED_LOCAL: readonly string[] = [
  "server/index-11.test.ts: 1",
  "server/index-12.test.ts: 1",
  "server/index-14.test.ts: 1",
  "server/index-15.test.ts: 1",
  "server/index-2.test.ts: 1",
  "server/index-3.test.ts: 1",
  "server/index-4.test.ts: 1",
  "server/index-5.test.ts: 1",
  "server/index-7.test.ts: 1",
  "server/index-8.test.ts: 1",
  "server/index-9.test.ts: 1",
  "server/index.test.ts: 1",
];

const writing = process.env.DMZ_FIXTURE_RATCHET_WRITE === "1";
if (writing) {
  const rewritten = (text: string, name: string, entries: readonly string[]): string => {
    const head = `const ${name}: readonly string[] = [\n`, open = text.indexOf(head) + head.length;
    return text.slice(0, open) + entries.map((entry) => `  ${JSON.stringify(entry)},\n`).join("") + text.slice(text.indexOf("];", open));
  };
  writeFileSync(SELF, rewritten(rewritten(readFileSync(SELF, "utf8"), "STILL_LOCAL", stillLocalNow()), "MIXED_LOCAL", mixedLocalNow()));
}

describe("the test files still in local mode", () => {
  const now = stillLocalNow();
  // A writing run checks the list it just wrote.
  const list: readonly string[] = writing ? now : STILL_LOCAL;
  const listed = new Set(list);

  it("gains no file: a new server starts in server mode", () => {
    const added = now.filter((file) => !listed.has(file));
    expect(added, "start these servers with serverMode: true (or startIdentityServer)").toEqual([]);
  });

  it("keeps no file that moved to server mode or is gone", () => {
    const found = new Set(now);
    const left = list.filter((file) => !found.has(file));
    expect(left, "take these off STILL_LOCAL (DMZ_FIXTURE_RATCHET_WRITE=1 rewrites it)").toEqual([]);
  });

  it("is sorted and lists each file once, as the writer leaves it", () => {
    expect([...list]).toEqual([...listed].sort());
  });

  it("never counts server/cloud-home.test.ts, which only names the entry and leaves with 2026-12-13-06", () => {
    expect(listed.has("server/cloud-home.test.ts")).toBe(false);
  });
});

describe("what counts as starting a local server", () => {
  it("is a launcher's call, not its import or a mention of the entry", () => {
    expect(startsLocalServer(`const fixture = await launchVerificationServer({});`)).toBe(true);
    expect(startsLocalServer(`useIndexServer();`)).toBe(true);
    expect(startsLocalServer(`import { launchVerificationServer } from "../scripts/control-dmz.ts";`)).toBe(false);
    expect(startsLocalServer(`// as server/index.ts does\nconst INDEX = readFileSync("server/index.ts");`)).toBe(false);
  });

  it("is a spawn of node on the server's entry, on serve or on launch", () => {
    expect(startsLocalServer(`spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {})`)).toBe(true);
    expect(startsLocalServer(`spawn(process.execPath, ["--experimental-strip-types", ENTRY, "serve", "--port", "1"])`)).toBe(true);
    expect(startsLocalServer(`spawn(process.execPath, ["--experimental-strip-types", CLI, "ui", "launch"])`)).toBe(true);
    expect(startsLocalServer(`spawn(process.execPath, [join(HERE, "fake-cli.ts")])`)).toBe(false);
  });

  it("ends once the file runs its server in server mode", () => {
    expect(startsLocalServer(`await launchVerificationServer(env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });`)).toBe(false);
    expect(startsLocalServer(`const server = await startIdentityServer();`)).toBe(false);
    expect(startsLocalServer(`spawn(process.execPath, [join(SERVER_DIR, "index.ts")], { env: { DMZ_MODE: "server" } })`)).toBe(false);
  });
});

describe("the server-mode files that keep a local block", () => {
  const now = mixedLocalNow();
  const list: readonly string[] = writing ? now : MIXED_LOCAL;

  it("gains no file and no launch: a local block only leaves", () => {
    expect(grownMixed(list, now), "start these servers with serverMode: true").toEqual([]);
  });

  it("keeps no count higher than the file has", () => {
    const found = new Set(now);
    expect(list.filter((entry) => !found.has(entry)), "take these down (DMZ_FIXTURE_RATCHET_WRITE=1 rewrites MIXED_LOCAL)").toEqual([]);
  });
});

describe("what counts as a local launch in a server-mode file", () => {
  it("is each serverMode: false of a file that also runs in server mode", () => {
    const server = `useIndexServer({ serverMode: true });`;
    expect(localLaunches(server)).toBe(0);
    expect(localLaunches(`${server}\nuseIndexServer({ serverMode: false });\nlaunchUi({ serverMode:false });`)).toBe(2);
    expect(localLaunches(`useIndexServer({ serverMode: false });`), "such a file is in STILL_LOCAL").toBe(0);
  });

  it("is none in a file that starts no server and only hands the option to a function", () => {
    expect(localLaunches(`createHost({ serverMode: true });\ncreateHost({ serverMode: false });`)).toBe(0);
  });

  it("is never one a comment mentions", () => {
    expect(localLaunches(`useIndexServer({ serverMode: true }); // not serverMode: false\n/* serverMode: false */\n// serverMode: false`)).toBe(0);
  });

  it("refuses a new file and a higher count, and lets a count fall", () => {
    const list = ["server/a.test.ts: 1", "server/b.test.ts: 2"];
    expect(grownMixed(list, ["server/a.test.ts: 1", "server/b.test.ts: 1"])).toEqual([]);
    expect(grownMixed(list, ["server/a.test.ts: 2", "server/b.test.ts: 2"])).toEqual(["server/a.test.ts: 2"]);
    expect(grownMixed(list, [...list, "server/c.test.ts: 1"])).toEqual(["server/c.test.ts: 1"]);
  });
});
