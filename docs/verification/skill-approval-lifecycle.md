# Learned-skill approval lifecycle

## Ordering regressions

```sh
pnpm exec vitest run src/state/store.test.ts src/components/ChatView.controls.test.ts src/components/ApprovalCard.test.ts server/skills.test.ts server/independent-task-store.test.ts
pnpm exec vitest run server/index.test.ts -t 'only enables the exact learned-skill'
pnpm typecheck
pnpm lint
```

The original failure is a slim bot event arriving before its full replacement
transcript. Previously this changed the thread ID but retained the deleted
thread's messages, including its pending approval. Subsequent snapshots were
ignored because the thread ID now matched, and Deny targeted the wrong thread.

The state tests assert immediate removal of the old transcript, a disabled
composer until its replacement arrives, full-snapshot-first ordering, replay
of intervening events, rejection of old buffered approval patches, and no
rollback from duplicate responses or navigation to another thread.

This proves the reported lifecycle with real server/renderer state and a
synthetic skill. It does not prove provider-specific tool behavior or recover
a bot that the user has already deleted.
