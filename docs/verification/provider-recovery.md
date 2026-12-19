# Provider images, authentication and thread approvals

Every command below uses a disposable home. No real account, API key,
provider charge, deployment, or running DmzBot workspace is involved.

## Real CLI transport checks

Pass the path to an already installed CLI. These checks never update it.

```sh
node --experimental-strip-types scripts/verify-claude-auth-settings.ts /absolute/path/to/claude
node --experimental-strip-types scripts/verify-claude-auth-settings.ts /absolute/path/to/claude --api-key
node --experimental-strip-types scripts/verify-opencode-permissions.ts /absolute/path/to/opencode
```

- Claude must complete **two** turns using the selected account's personal
  `apiKeyHelper`, and again with `settings.json`'s API key. All authenticated
  model requests go to the fake local Anthropic endpoint. An unrelated
  personal SessionStart hook must not run. The bot's own settings file, kept
  outside the turn's folder, must run its Stop hook in that folder, and a field
  in it Claude Code would refuse must not cost the turn its authentication
  (Claude Code drops a whole settings file over one such field, and the bot's
  settings ride in DMZ's own `--settings` file). DMZ retains project settings but
  projects only account authentication from personal settings. Explicit DMZ
  credentials/endpoints take precedence as a pair.
- OpenCode must actually read a synthetic file **outside** its workspace in
  Full mode without a permission request. The same native session resumes in
  Ask, where denying the request prevents the read, then resumes in Full and
  reads it again. Only the spawned turn receives the native permission
  override; personal/project configuration is not rewritten. Verified with
  OpenCode 1.18.27 on macOS; this does not prove Windows filesystem ACLs or
  third-party plugins and custom agent policies.
  The same fixture then returns one HTTP 400 from the local model endpoint.
  The failed turn must finish once, and an explicit next message must read the
  receipt successfully in the same native session. No failed prompt is
  automatically replayed.

These prove transport/auth integration, not hosted image interpretation,
subscription entitlement, Console-profile availability, or production API
uptime. If Claude still reports signed out, compare its `/status` Profile
and the account selected in DMZ; never request the user's keys or tokens.

## ACP internal-error recovery

```sh
pnpm exec vitest run server/drivers/acp/acp.test.ts server/acp-recovery.e2e.test.ts server/resume-recovery.test.ts server/delta-context.test.ts server/incidents.e2e.test.ts server/room-coordination.e2e.test.ts
```

The ACP transport fixture injects an internal RPC error, including one after
partial output. The failed turn completes once without automatically resending
it. The failed process is retired; a subsequent explicit turn resumes the durable
session on a fresh process and can complete in the same DMZ thread. Where a
native session can no longer be loaded, the replacement receives the canonical
conversation history rather than only the latest message.

The server-level fixture uses a disposable verification workspace and the fake
ACP executable. It checks that an RPC failure releases the busy state, preserves
the thread's transcript, and allows another message without deleting the bot or
thread. The incident and coordination fixtures separately check Chief retries
and failed peer completion.

These checks establish recovery behavior, not the cause of a particular user's
provider outage. OpenCode's generic `-32603` service error can cover directory,
configuration, session, or upstream API failures. Its presence alone does not
prove that a working-folder path is wrong, and restarting cannot repair a
persistently invalid account or provider configuration.

## Isolated server and real UI

```sh
pnpm exec vitest run server/approval-modes.e2e.test.ts
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/model-switch-ui.e2e.test.ts scripts/testing/sidebar-attention-ui.e2e.test.ts scripts/testing/delete-pending-approval-ui.e2e.test.ts
```

The server test runs a real server in server mode with fake Claude, Codex and
Antigravity providers. Assertions cover:

- Claude gets the engine's own level on every turn of one bot: Full, Auto,
  Auto-accept edits and Ask.
- Antigravity runs in its native Full mode under Full without a card, and asks a
  person under Ask and Auto; a question stays interactive under Full.
- A turn another bot sends runs in the target's level and never borrows the
  sender's authority; Custom is treated as Auto and shows the native card.

The screen tests drive the real renderer in a headless browser through
`control-dmz ui`: the approval menu and the model switch, the sidebar's
attention marks, and a thread deleted while an approval is pending. Screenshots
are written under `.dmz-scratch/verify-evidence/`.

## Regression checks

```sh
pnpm exec vitest run server/drivers/acp/acp.test.ts server/drivers/claude.test.ts server/drivers/claude-auth.test.ts server/drivers/codex.test.ts server/drivers/retry.test.ts server/store.test.ts src/components/ChatView.controls.test.ts
node --test electron/approval-trusted-mode.node-test.mjs
pnpm typecheck
pnpm lint
```

The tests also cover image-byte redaction, unknown ACP runtimes, private
authentication-file permissions and cleanup, explicit credential precedence,
authentication rotation on retained sessions, crash recovery at every grant
phase, and safety failures delivered as RPC errors or completion events.

Codex safety monitoring is independent of tool approval settings. This change
preserves the actual provider error, prevents automatic replay, and explains
the distinction; it does **not** bypass provider safety or claim to fix an
unseen deployment refusal. See the [official Codex safety guidance](https://learn.chatgpt.com/docs/agent-approvals-security#safety-monitoring-and-paused-tasks).

Claude's account settings are documented in [Claude Code settings](https://code.claude.com/docs/en/settings).
