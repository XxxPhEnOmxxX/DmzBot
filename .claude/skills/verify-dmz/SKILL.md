---
name: verify-dmz
description: "Verify DmzBot server and conversation changes against an isolated fake-engine instance before claiming they work."
---

# Verify DmzBot

Follow the canonical instructions in `docs/verification/README.md`. Use its
shared control tool; do not improvise raw API calls or drive the user's live
DmzBot instance. The canonical feature map currently covers only the
server flows that tool can prove.

A new check runs its fixture in server mode, as that file's "Server mode"
section says: `serverMode: true` on the launcher, and requests through the
fixture's `api()` as a seeded person. Plain requests from this machine are no
longer trusted.
