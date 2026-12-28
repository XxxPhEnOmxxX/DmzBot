// Every test file gets a throwaway home, so DATA_DIR (~/.dmzbot) never touches the real one;
// os.homedir() reads HOME / USERPROFILE at call time, and this runs before server/config.ts is imported.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach } from "vitest";

import { removeTempDir } from "./cleanup.ts";
import { noHostContainerEnv } from "./container-env.ts";

// Every server and fake CLI a test starts compiles the same TypeScript again; a cache shared by all of a run's workers
// keeps the compiled code (keyed by its source, so a changed file or a clock hook's rewrite compiles afresh).
process.env.NODE_COMPILE_CACHE ??= join(tmpdir(), "dmz-node-compile-cache");
const home = mkdtempSync(join(tmpdir(), "dmz-test-home-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
// A test server with the host's PATH can adopt and recreate the installed app's Local VM.
Object.assign(process.env, noHostContainerEnv(home));
// A provider that answers 5xx retries with backoff: no test should wait out real seconds.
process.env.FAKE_OPENAI_COMPAT_RETRY_SCALE ??= "0.001";
// DMZ_DATA_DIR must never escape the throwaway home the suite deletes.
delete process.env.DMZ_DATA_DIR;
// The model manifest comes from the bundled copy in tests; refreshing it would be a network call in every server boot.
process.env.DMZ_DISABLE_MODEL_MANIFEST_FETCH = "1";
// Do not let a developer's Hermes global config path leak into per-test homes.
delete process.env.HERMES_HOME;
// A ChatGPT-plan turn links the person's Codex home ($CODEX_HOME or ~/.codex) into its own: keep it in the throwaway home.
delete process.env.CODEX_HOME;
// The Grok (SuperGrok) engine reads $GROK_HOME before ~/.grok: keep it in the throwaway home too.
delete process.env.GROK_HOME;
// Pi turns copy from the person's Pi agent folder ($PI_CODING_AGENT_DIR or ~/.pi/agent): keep it in the throwaway home.
delete process.env.PI_CODING_AGENT_DIR;
// A run started from a Claude Code session inherits that session's settings and tokens. None is the test server's, and
// the bot box refuses to start an engine that would hold one of them.
for (const name of Object.keys(process.env)) if (name === "CLAUDECODE" || name.startsWith("CLAUDE_CODE_")) delete process.env[name];
// The canonical event log's bounds are server settings; a developer's shell must not shrink a test bus's queue.
for (const name of ["DMZ_EVENT_LOG_BATCH_LINES", "DMZ_EVENT_LOG_QUEUE_BYTES", "DMZ_EVENT_LOG_QUEUE_EVENTS", "DMZ_EVENT_LOG_DRAIN_THREADS"]) delete process.env[name];
// No server in a test downloads the project's announcement cards; its tests hand the store a fake fetch.
process.env.DMZ_DISABLE_ANNOUNCEMENTS = "1";
// Named explicitly although homedir() already covers it: the device tests delete this directory wholesale.
process.env.DMZ_COMPANION_DIR = join(home, ".dmzbot-companion");

// Product code follows navigator.language; pin it so English assertions do not depend on the host locale.
Object.defineProperty(globalThis.navigator, "language", { value: "en", configurable: true });
// Page tests drive the live feed through a fake EventSource; without this a direct page would open a real socket first.
if ("window" in globalThis) Reflect.deleteProperty(globalThis, "WebSocket");

// The thread rows' test checks (registry-dual.ts, thread-rows/checks.ts) run in every test.
process.env.DMZ_THREAD_ROWS_CHECK ??= "1";

// Windows will not remove a directory holding an open SQLite database: close it before the reset. message-db.ts
// registers its close once a test loads it: importing it here would load SQLite (about 0.25 s) in every file, most of
// which never open it.
// The same for registry.db (registered by registry-dual.ts once loaded); and a thread-rows check that failed inside a
// deferred save, which only logs there, fails the test that made it.
const hooks = globalThis as { dmzCloseMessageDb?: () => void; dmzCloseThreadRows?: () => void; dmzThreadRowsCheckFailures?: string[] };
const closeMessageDb = () => hooks.dmzCloseMessageDb?.();
afterEach(closeMessageDb);
afterEach(() => {
  hooks.dmzCloseThreadRows?.();
  const failures = hooks.dmzThreadRowsCheckFailures?.splice(0) ?? [];
  if (failures.length) throw new Error(failures.join("\n"));
});

// Windows holds a live process's cwd, and a just-killed CLI lets go a beat after the kill returns.
afterAll(async () => {
  closeMessageDb();
  await removeTempDir(home);
});
