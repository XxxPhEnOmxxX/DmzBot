# Security Policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

- Use GitHub's private vulnerability reporting:
  <https://github.com/XxxPhEnOmxxX/DmzBot/security/advisories/new>. The report stays visible
  only to you and the maintainers until a fix is published.

You'll get a response as soon as possible, normally within a few days.

## Scope notes for researchers

- The server binds **127.0.0.1 only**, behind the owner's HTTPS proxy. Anonymous callers get only
  the public routes (health, brand, the sign-in pages); every other request needs a signed-in
  person's session or a script token, and loopback gives no trust. Built-in agent integrations use
  narrower per-turn capabilities. Anything that makes it reachable from off-machine without a
  session, lets one bot reuse another turn's capability, or lets
  a local *unprivileged other user* drive it is a vulnerability. A session-less caller on
  loopback — which includes every bot's shell — is a stranger to every route that asks for a person
  (`server/identity/route-gate.ts`); reaching an admin route or approving a card that way is a
  vulnerability.
- The command line has no sign-in of its own (`dmzbot login` is retired and `/api/auth/cli-login`
  is off). It uses a script token a signed-in person creates, read from `DMZBOT_TOKEN` or
  `--token-file`, or, for a few commands run inside the server container with `--as EMAIL`, an
  operator credential (`docs/headless-cli.md`). A way to get either without that person or that
  container is a vulnerability.
- API keys live in `~/.dmzbot/config.json` and are write-only through the API (`configured`
  booleans out, never values). The desktop app, which kept AI provider and service keys in an
  OS-encrypted store (`credentials.bin`), was retired by change 2026-12-14-26, step 6; OpenCode provider keys, per-engine `environment`
  or `key` values, MCP env and header values and `mcp-oauth.json` stay plaintext on every install,
  except a key a bot set from a secret card, which `config.json` holds only as a `vault:<id>` pointer
  into the sealed Vault. Any path
  that echoes a stored secret back — API response, SSE event,
  log line, argv visible in `ps` — is a vulnerability.
- Agents run real CLIs (`claude`, `codex`) with the user's own privileges, and the permission broker
  is the consent layer for risky actions. Bypasses of the broker (approving without a user decision,
  spoofing the broker socket) are vulnerabilities unless that bot is explicitly set to **Full
  access**. Full access is a standing user decision to approve provider permission requests; it must
  never answer questions or silently broaden product-level confirmations such as credentials,
  routines, skills, or peer communication.
- The announcements file (`announcements/announcements.json`, downloaded from `main`; `docs/announcements.md`) is
  untrusted input to every install. A card that renders markup, runs anything, navigates the app's own window, opens a
  non-https address, loads a picture from outside the repository's `announcements/` folder, or makes the download carry
  anything identifying the install or the person is a vulnerability.
- Spawning must never route user-influenced strings through a shell. Report any `shell: true` /
  `cmd.exe` string-building you find.
