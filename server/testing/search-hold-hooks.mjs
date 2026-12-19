// Loaded with --import (through NODE_OPTIONS) in an isolated server-mode fixture, never bundled: while the file named by
// DMZ_TEST_SEARCH_HOLD exists, a message search that already found its rows waits before it answers, and writes the rows it
// found to `<file>.ready`. A test changes someone's audience in that gap and reads what the search then sends back.
import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

import { MessageSearchWorker } from '../message-search-worker.ts';

const hold = process.env.DMZ_TEST_SEARCH_HOLD;
if (!hold || !process.env.DMZ_DATA_DIR || process.env.DMZ_DATA_DIR !== process.env.HOME) {
  throw new Error('The search hold stand-in requires an explicitly isolated fixture and a file to wait on');
}

const search = MessageSearchWorker.prototype.search;
MessageSearchWorker.prototype.search = async function (...args) {
  const hits = await search.apply(this, args);
  if (existsSync(hold)) {
    // Signalled only after real SQLite results exist, before the HTTP await resumes.
    writeFileSync(`${hold}.ready`, JSON.stringify(hits));
    const deadline = Date.now() + 10_000;
    while (existsSync(hold)) {
      if (Date.now() > deadline) throw new Error('The held search result was not released');
      await delay(5);
    }
  }
  return hits;
};
