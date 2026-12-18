// Loaded via --import by the e2e that drive the real server through a state file: clock, stall, watchdog and
// completion seams over the real server, MCP config and fake driver.
import { registerHooks } from 'node:module';
const state = process.env.DMZ_TEST_VM_STATE;
if (!state) throw new Error('An explicit isolated VM state file is required');
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url.endsWith('/computer-control.ts') && process.env.DMZ_TEST_LEASE_GRACE_MS) {
      return { ...result, source: String(result.source).replace('const LEASE_GRACE_MS = 60_000;', `const LEASE_GRACE_MS = ${Number(process.env.DMZ_TEST_LEASE_GRACE_MS)};`) };
    }
    if (url.endsWith('/server/index.ts') && (process.env.DMZ_TEST_SCREEN_POLL_MS || process.env.DMZ_TEST_STALL_RELEASE_MS)) {
      let source = String(result.source);
      const seam = (anchor, replacement, count = 1) => {
        if (source.split(anchor).length !== count + 1) throw new Error(`Clock seam changed: ${anchor}`);
        source = source.replaceAll(anchor, replacement);
      };
      if (process.env.DMZ_TEST_SCREEN_POLL_MS) seam('const SCREEN_POLL_MS = 6000;', `const SCREEN_POLL_MS = ${Number(process.env.DMZ_TEST_SCREEN_POLL_MS)};`);
      // The interrupt grace a stalled or timed-out turn keeps its computer and busy flag for: the watchdog's and a room turn's.
      if (process.env.DMZ_TEST_STALL_RELEASE_MS) seam('const release = setTimeout(releaseOwnership, 6_000);', `const release = setTimeout(releaseOwnership, ${Number(process.env.DMZ_TEST_STALL_RELEASE_MS)});`, 2);
      return { ...result, source };
    }
    if (url.endsWith('/routes/desktop-viewer.ts') && process.env.DMZ_TEST_VIEWER_RECHECK_MS) {
      return { ...result, source: String(result.source).replace('const RECHECK_MS = 5_000;', `const RECHECK_MS = ${Number(process.env.DMZ_TEST_VIEWER_RECHECK_MS)};`) };
    }
    if (url.endsWith('/computer-idle.ts')) {
      return { ...result, source: `import { readFileSync as readVmIdle } from 'node:fs';\n` +
        String(result.source).replaceAll('checkedIdleMs(idleMs)', `(JSON.parse(readVmIdle(${JSON.stringify(state)}, 'utf8')).idleMs ?? checkedIdleMs(idleMs))`) };
    }
    if (url.endsWith('/drivers/claude.ts')) {
      return { ...result, source: `import { existsSync as existsVmRelease, readFileSync as readVmEvents, writeFileSync as writeVmEvent } from 'node:fs';\n` +
        String(result.source).replace('for (const l of Array.from(listeners)) l(event);',
          `if (event.type === 'turn.completed') {\n        const fixture = JSON.parse(readVmEvents(${JSON.stringify(state)}, 'utf8'));\n        if (fixture.dropCompletion) return;\n        if (fixture.holdCompletion) { writeVmEvent(${JSON.stringify(state)} + '.completionheld', event.turnId ?? ''); const timer = setInterval(() => { if (!existsVmRelease(${JSON.stringify(state)} + '.releasecompletion')) return; clearInterval(timer); writeVmEvent(${JSON.stringify(state)} + '.latecompleted', event.turnId ?? ''); for (const l of Array.from(listeners)) l(event); }, 10); return; }\n      }\n      for (const l of Array.from(listeners)) l(event);`) };
    }
    if (url.endsWith('/turn-watchdog.ts')) {
      return { ...result, source: `import { readFileSync as readVmWatch } from 'node:fs';\n` +
        String(result.source).replace('this.opts = opts;', 'this.opts = { ...opts, checkMs: 30 };')
          .replace('at - turn.lastEventAt < silentMs', `at - turn.lastEventAt < (JSON.parse(readVmWatch(${JSON.stringify(state)}, 'utf8')).stall ? 0 : JSON.parse(readVmWatch(${JSON.stringify(state)}, 'utf8')).stallThread === turn.threadId ? 100 : silentMs)`) };
    }
    if (url.endsWith('/turn-dispatch-guard.ts')) {
      // wedgeClear parks a room turn inside waitForClear; the clearwait marker proves it got there.
      return { ...result, source: `import { readFileSync as readVmClear, writeFileSync as writeVmClear } from 'node:fs';\n` +
        String(result.source).replace('async waitForClear(threadId: string): Promise<void> {',
          `async waitForClear(threadId: string): Promise<void> {\n      writeVmClear(${JSON.stringify(state)} + '.clearwait', '1');\n      while (JSON.parse(readVmClear(${JSON.stringify(state)}, 'utf8')).wedgeClear) await new Promise((resolve) => setTimeout(resolve, 20));`) };
    }
    if (url.endsWith('/room-turn-timeout.ts')) {
      return { ...result, source: `import { readFileSync as readVmDeadline } from 'node:fs';\n` +
        String(result.source).replace('this.limitMs = roomTurnTimeoutMs(minutes);',
          `this.limitMs = JSON.parse(readVmDeadline(${JSON.stringify(state)}, 'utf8')).timeout ? 5000 : roomTurnTimeoutMs(minutes);`) };
    }
    return result;
  },
});
