// A refusal without `errorKey` reaches a person in English whatever their language (2026-12-27-23). The counts below are
// what was left that way; they may only go down. A new refusal uses `userError` (server/user-errors.ts). Counted, line by
// line: an English `error:` literal in server/routes (not the agent-facing internal-*), and an English error thrown with a
// 4xx status there or in server/index.ts. Forms split over lines or passing a variable are not seen.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const LITERAL = /\berror:\s*["'`]/;
const THROWN = /new Error\(["'`].*status:\s*4\d\d/;
const KEYED = /userError|errorKey/;

const UNKEYED: Record<string, number> = {
  "server/routes/agent-links.ts": 5,
  "server/routes/agent-network.ts": 6,
  "server/routes/announcements.ts": 1,
  "server/routes/antigravity-accounts.ts": 4,
  "server/routes/antigravity-leftovers.ts": 2,
  "server/routes/app-hosting.ts": 2,
  "server/routes/app-settings.ts": 2,
  "server/routes/app-suggestions.ts": 2,
  "server/routes/automation-activity.ts": 5,
  "server/routes/automation-mandate.ts": 3,
  "server/routes/bot-access.ts": 2,
  "server/routes/bot-holds.ts": 8,
  "server/routes/bot-library.ts": 1,
  "server/routes/bot-memory.ts": 24,
  "server/routes/bot-messages.ts": 38,
  "server/routes/bot-order.ts": 3,
  "server/routes/bot-patch.ts": 61,
  "server/routes/bot-settings.ts": 19,
  "server/routes/bot-skills.ts": 27,
  "server/routes/bot-soul-history.ts": 17,
  "server/routes/bot-unit.ts": 5,
  "server/routes/bot-usage.ts": 2,
  "server/routes/bots-create.ts": 17,
  "server/routes/browser-evidence.ts": 4,
  "server/routes/browser-sites.ts": 4,
  "server/routes/browser-viewers.ts": 20,
  "server/routes/bulk-delete.ts": 3,
  "server/routes/burst.ts": 6,
  "server/routes/calendar-calls.ts": 4,
  "server/routes/call-route.ts": 1,
  "server/routes/capabilities.ts": 1,
  "server/routes/capability-profiles.ts": 2,
  "server/routes/channel-event.ts": 6,
  "server/routes/channels.ts": 51,
  "server/routes/chat-apps.ts": 15,
  "server/routes/check-backs.ts": 7,
  "server/routes/cloud-computer-recovery.ts": 6,
  "server/routes/composio-users.ts": 4,
  "server/routes/computer-journal.ts": 2,
  "server/routes/computers.ts": 23,
  "server/routes/config.ts": 31,
  "server/routes/connectors.ts": 3,
  "server/routes/custom-domain.ts": 4,
  "server/routes/decider.ts": 3,
  "server/routes/desktop-viewer.ts": 9,
  "server/routes/email.ts": 7,
  "server/routes/event-channel-tool.ts": 3,
  "server/routes/event-channels.ts": 6,
  "server/routes/external-runtimes.ts": 7,
  "server/routes/github-sign-in.ts": 6,
  "server/routes/group-order.ts": 1,
  "server/routes/groups.ts": 11,
  "server/routes/helper-suggestion.ts": 1,
  "server/routes/helper-tools.ts": 1,
  "server/routes/image-settings.ts": 2,
  "server/routes/image-tools.ts": 5,
  "server/routes/inbox.ts": 5,
  "server/routes/instances.ts": 61,
  "server/routes/jobs.ts": 9,
  "server/routes/limit-resets.ts": 9,
  "server/routes/live.ts": 12,
  "server/routes/local-apps.ts": 10,
  "server/routes/logins.ts": 17,
  "server/routes/mcp-servers.ts": 11,
  "server/routes/mcp-tool-classes.ts": 2,
  "server/routes/me.ts": 12,
  "server/routes/memory-history.ts": 2,
  "server/routes/network-connectors.ts": 8,
  "server/routes/notifications.ts": 1,
  "server/routes/org.ts": 3,
  "server/routes/own-mcp-http.ts": 2,
  "server/routes/own-sign-in.ts": 4,
  "server/routes/pinned-client-thread.ts": 1,
  "server/routes/postiz.ts": 4,
  "server/routes/provider-credentials.ts": 11,
  "server/routes/published-apps.ts": 3,
  "server/routes/published-pages.ts": 6,
  "server/routes/reactions.ts": 2,
  "server/routes/resource-grants.ts": 4,
  "server/routes/room-holds.ts": 5,
  "server/routes/routines.ts": 6,
  "server/routes/saved-steps.ts": 2,
  "server/routes/secret-cards.ts": 3,
  "server/routes/settings-own-apps.ts": 1,
  "server/routes/setup-import-upload.ts": 2,
  "server/routes/setup-request.ts": 3,
  "server/routes/share.ts": 7,
  "server/routes/side-question.ts": 7,
  "server/routes/sign-in-cards.ts": 2,
  "server/routes/sign-in.ts": 1,
  "server/routes/skill-share.ts": 4,
  "server/routes/skills-for-all-bots.ts": 3,
  "server/routes/status.ts": 16,
  "server/routes/stop-line.ts": 2,
  "server/routes/suggested-reply.ts": 4,
  "server/routes/tasks.ts": 52,
  "server/routes/team-connections.ts": 22,
  "server/routes/team-context.ts": 11,
  "server/routes/team-files.ts": 11,
  "server/routes/team-owners.ts": 2,
  "server/routes/teams.ts": 11,
  "server/routes/thread-models.ts": 5,
  "server/routes/thread-pages.ts": 5,
  "server/routes/threads.ts": 43,
  "server/routes/time-zone.ts": 2,
  "server/routes/today.ts": 3,
  "server/routes/tts.ts": 5,
  "server/routes/undo.ts": 1,
  "server/routes/update-check.ts": 8,
  "server/routes/usage.ts": 12,
  "server/routes/vault.ts": 15,
  "server/routes/video-settings.ts": 1,
  "server/routes/waits.ts": 1,
  "server/routes/web-panels.ts": 1,
  "server/routes/webhooks.ts": 8,
  "server/routes/what-changed.ts": 2,
  "server/routes/workspace-banner.ts": 2,
  "server/routes/x-connector.ts": 1,
  "server/index.ts": 52,
};

const unkeyed = (text: string, routes: boolean) => text.split("\n")
  .filter((line) => (THROWN.test(line) || (routes && LITERAL.test(line))) && !KEYED.test(line)).length;

describe("server refusals without a catalog key", () => {
  it("counts the literal and the thrown forms, not the keyed ones", () => {
    const sample = [
      'return json(res, 409, { error: "stop it first" });',
      'throw Object.assign(new Error("no such room"), { status: 404 });',
      'return json(res, 409, userError("serverError.room.busy"));',
      'throw Object.assign(new Error("x"), userErrorFields(userError("serverError.room.nameEmpty")), { status: 400 });',
    ].join("\n");
    expect(unkeyed(sample, true)).toBe(2);
    expect(unkeyed(sample, false)).toBe(1);
  });

  it("do not grow", () => {
    const routes = execFileSync("git", ["ls-files", "server/routes"], { cwd: ROOT, encoding: "utf8" }).split("\n")
      .filter((file) => file.endsWith(".ts") && !file.includes(".test.") && !file.includes("/internal-"));
    const grown = [...routes, "server/index.ts"].flatMap((file) => {
      const count = unkeyed(readFileSync(new URL(file, ROOT), "utf8"), file !== "server/index.ts");
      const allowed = UNKEYED[file] ?? 0;
      return count > allowed ? [`${file}: ${count} refusals without errorKey, at most ${allowed}; use userError`] : [];
    });
    expect(grown).toEqual([]);
  });
});
