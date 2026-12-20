# ChatGPT plan sign-in

The **ChatGPT plan** account in Settings → AI → Providers is separate from the legacy
Codex login and Company models. Add a named ChatGPT account there to use a
ChatGPT identity of its own, then select a model from that account's refreshed
catalog. The model slug is preserved exactly, including `gpt-6.1-sol` when OpenAI
returns it. This does not migrate existing bots or silently switch their billing.
Signing out retains the account's registration.

**Continue with ChatGPT**, OpenAI's browser flow with a loopback callback, does
not run on a server: every request arrives through the reverse proxy, so
`POST /api/instances/chatgpt/auth/start` answers `403` ("Continue with ChatGPT
on the computer running …: this sign-in finishes in a browser there.") and
returns no authorization URL. The sign-in on a server is the device code, below.

Before this was fixed, saving any provider setting wrote the built-in `chatgpt`
entry without `authMode: "chatgpt-plan"`, so it ran as a second copy of the first
Codex account (same login, home and usage). On the first start after the fix,
`server/chatgpt-plan-migration.ts` moves that entry's bots, chats' resume points,
the new-bot default and the Automatic recovery backup to `codex`, the login they
really ran on, then writes the sign-in mode into the saved entry so the move never
runs again. The ChatGPT plan row then waits for its own sign-in. A row that still holds its own sign-in from before (browser credentials,
or a device login in its own home) keeps its bots, since it comes back signed in. An entry with its own `CODEX_HOME`, Company billing or a direct API is
the person's own setup and is left alone. No token or login is copied between them.

## On a server

A ChatGPT account added in Settings is Codex's own login: `codex login
--device-auth` writes into the account's own Codex home,
`providers/chatgpt-plan/<account-hash>/codex` (owner-only), the same device-code
sign-in the first Codex account uses on a server. `codex login status`, `codex
logout`, the account name, model list, usage limits and every turn of that
account use that home; the first Codex account keeps `$CODEX_HOME` or `~/.codex`.
The person's Codex setup (config.toml, skills, plugins) is linked in; the login
and chats are not. Do not use the dynamic local client in a paid hosted service,
copy a token from another machine to a server, or silently use API billing.

## Verification

```sh
pnpm exec vitest run server/drivers/chatgpt-plan-auth.test.ts server/drivers/codex.test.ts server/chatgpt-plan-api.test.ts
pnpm exec vitest run src/components/ChatGptPlanSignIn.interaction.test.ts src/components/DeviceSignIn.test.ts src/components/EnginesSettings.test.ts src/components/EngineSetup.test.ts src/components/ModelPicker.interaction.test.ts src/components/ChatView.controls.test.ts
pnpm typecheck
pnpm i18n:check
PROBE_CODEX=/path/to/codex node --experimental-strip-types scripts/verify-chatgpt-plan.mjs
```

All fixtures use temporary homes and synthetic identities/endpoints; none require
a real subscription or modify a running server. OAuth tests exercise a real
loopback listener and signed synthetic JWTs, rejection of invalid callbacks and
identities, denied consent, cancellation, replay, refresh rotation across separate
processes, and remote revocation. HTTP tests launch the real server with fake
engines and check named account creation, per-admin flow ownership, cancellation,
remote refusal, and absence of authorization URLs/tokens from public snapshots.

The native probe uses the installed Codex binary with a temporary home and a
loopback Responses endpoint. On Codex 0.159.0, fresh and resumed `gpt-6.1-sol`
turns completed with bearer authorization, `store:false`, `stream:true`, array
input, and no `tool_search`. These are transport/protocol checks, **not** evidence
that a real account has model entitlement or that hosted access is approved.

Before announcing production availability, complete one real device-code
sign-in on a server with the account owner and a short model reply. No real sign-in or paid
inference was performed during this implementation.
