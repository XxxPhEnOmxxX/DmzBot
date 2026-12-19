---
name: verify-dmz
description: "Verify DmzBot server and conversation changes against an isolated fake-engine instance before claiming they work."
---

# Verify DmzBot

Follow the canonical instructions in `docs/verification/README.md`. Use its
shared control tool; do not improvise raw API calls or drive the user's live
DmzBot instance. The canonical feature map currently covers only the
server flows that tool can prove.

The fixture starts in server mode, as that file's "Server mode" section says:
requests go through the fixture's `api()` as a seeded person, and the headless
verbs take its `env`. Plain requests from this machine are not trusted.
`serverMode: false` (`--local-mode`) is the exception, for what only exists in
local mode.
