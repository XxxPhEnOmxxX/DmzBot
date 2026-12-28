// Many people from outside writing to one bot at the same moment, by the simulated messenger, on a real server in a
// temporary home with the repository's fake engine: how long each waits for the answer, what memory it takes, and that no
// message is lost or answered twice. No AI account is used and no user data is touched.
//
//   node scripts/messenger-load.mjs --contacts 50 --gate on|off [--turn-ms 3000] [--wait 600] [--floor-mb 5000]
//     [--profile <folder>: a CPU profile of each process of the server]
//
// `gate`: whether turns wait for room (server/engine-memory.ts). The engine here is a small process: a real one takes
// several times its memory, so the memory it says is of the server and of as many processes, not of a real engine.
// Stops at once when the machine has less than `floor-mb` left, since others may be using it. On a shared machine, run it
// under a limit of its own as well: systemd-run --scope -p MemoryMax=12G -p MemorySwapMax=0 node scripts/messenger-load.mjs …
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";

import { createMessengers } from "../server/identity/messengers.ts";
import { createOrg } from "../server/identity/org.ts";
import { startIdentityServer } from "../server/testing/identity-server.ts";

const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
};
const CONTACTS = Number(arg("contacts", "50")), GATE = arg("gate", "on"), TURN_MS = Number(arg("turn-ms", "3000"));
const WAIT_MS = Number(arg("wait", "600")) * 1_000, FLOOR_MB = Number(arg("floor-mb", "5000"));
const PROFILE = arg("profile", ""), HOOKS = new URL("../server/testing/simulated-messenger-hooks.mjs", import.meta.url).href;
if (!Number.isInteger(CONTACTS) || CONTACTS < 1 || !["on", "off"].includes(GATE)) throw new Error("Usage: --contacts <number> --gate on|off");

const folder = mkdtempSync(join(tmpdir(), "dmz-messenger-load-")), MB = 1024;
const number = (text, name) => Number(new RegExp(`^${name}:\\s+(\\d+)`, "m").exec(text)?.[1] ?? 0);
const available = () => Math.round(number(readFileSync("/proc/meminfo", "utf8"), "MemAvailable") / MB);
/** The server's processes and what they hold, each shared page divided among those who share it. */
function weigh() {
  const parents = new Map();
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try { parents.set(Number(pid), number(readFileSync(`/proc/${pid}/status`, "utf8"), "PPid")); } catch { /* It ended. */ }
  }
  const tree = new Set([process.pid]);
  for (let grown = true; grown;) {
    grown = false;
    for (const [pid, parent] of parents) if (tree.has(parent) && !tree.has(pid)) { tree.add(pid); grown = true; }
  }
  tree.delete(process.pid);
  let total = 0, largest = 0;
  for (const pid of tree) {
    try {
      const held = number(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"), "Pss") / MB;
      total += held;
      largest = Math.max(largest, held);
    } catch { /* It ended. */ }
  }
  return { processes: tree.size, total: Math.round(total), largest: Math.round(largest) };
}
const quantile = (values, q) => values.length ? Math.round(values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))]) : null;

const server = await startIdentityServer({
  NODE_OPTIONS: `--import=${HOOKS}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
  ...(PROFILE ? { NODE_OPTIONS: `--import=${HOOKS} --cpu-prof --cpu-prof-dir=${PROFILE}` } : {}),
  FAKE_CLAUDE_STARTUP_MS: String(TURN_MS), DMZ_TURNS_MAX_RUNNING: GATE === "on" ? "auto" : "off",
}, { features: { singleLine: true } });
let stopping;
const stop = () => stopping ??= server.stop().finally(() => { rmSync(folder, { recursive: true, force: true }); });
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void stop().finally(() => process.exit(1)); });
try {
  const owner = server.ownerCookie(), made = await server.answer("POST", "/api/bots", owner, {}, { name: "Front", visibility: "everyone" });
  if (made.status >= 300) throw new Error(`The bot was not made: ${made.status}`);
  let channel;
  await server.restart(() => server.database((db) => {
    const by = String(db.prepare("SELECT id FROM people WHERE email = 'owner@example.test'").get().id), messengers = createMessengers(db, createOrg(db).read);
    messengers.judgeWith({ bot: (id) => ({ name: id, owner: null, own: false }), ownBotOf: () => null, gaps: () => ({}) });
    const { id, revision } = messengers.add(by, { kind: "simulated", name: "Front", place: { at: "company" }, default: { bot: made.body.bot.id } });
    messengers.changeLink(by, id, revision, messengers.linksOf(id)[0].id, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
    channel = messengers.change(by, id, revision + 1, { on: true }).id;
  }));
  await delay(3_000);

  const before = weigh(), free = available(), began = performance.now(), answers = new Map();
  appendFileSync(join(folder, "in.jsonl"), Array.from({ length: CONTACTS }, (_, n) => JSON.stringify({ channel, news: {
    is: "message", id: `m${n}`, at: Date.now(), conversation: { id: `c${n}`, kind: "direct" }, from: { id: `c${n}`, name: `Contact ${n}` }, text: `question ${n}`,
  } })).join("\n") + "\n");
  // How long the server leaves anybody else without an answer meanwhile.
  let silent = 0, watching = true;
  const watch = (async () => {
    while (watching) {
      const asked = performance.now();
      await server.call("GET", "/api/health").catch(() => {});
      silent = Math.max(silent, performance.now() - asked);
      await delay(100);
    }
  })();
  let peak = before, least = free, weighed = 0, short = false, quiet = 0, read = 0;
  // A while past the last answer, for one said twice to show.
  while (performance.now() - began < WAIT_MS && quiet < 30) {
    await delay(100);
    const now = performance.now(), lines = existsSync(join(folder, "out.jsonl")) ? readFileSync(join(folder, "out.jsonl"), "utf8").split("\n").slice(0, -1) : [];
    for (const line of lines.slice(read)) {
      const { conversation, text } = JSON.parse(line);
      answers.set(conversation, [...answers.get(conversation) ?? [], { ms: now - began, text }]);
    }
    read = lines.length;
    quiet = answers.size === CONTACTS ? quiet + 1 : 0;
    least = Math.min(least, available());
    if (least < FLOOR_MB) { short = true; break; }
    if (now - weighed > 1_000) {
      weighed = now;
      const held = weigh();
      peak = { processes: Math.max(peak.processes, held.processes), total: Math.max(peak.total, held.total), largest: Math.max(peak.largest, held.largest) };
    }
  }
  watching = false;
  await watch;
  const all = [...answers.values()], first = all.map(([one]) => one.ms), texts = new Map();
  for (const { text } of all.flat()) texts.set(text.slice(0, 80), (texts.get(text.slice(0, 80)) ?? 0) + 1);
  console.log(JSON.stringify({
    contacts: CONTACTS, gate: GATE, turnMs: TURN_MS, ...(short ? { stopped: `the machine had less than ${FLOOR_MB} MB left` } : {}),
    answered: answers.size, unanswered: CONTACTS - answers.size, saidTwice: all.filter((one) => one.length > 1).length,
    answerMs: { fastest: quantile(first, 0), half: quantile(first, 0.5), p95: quantile(first, 0.95), slowest: quantile(first, 1) },
    longestSilenceMs: Math.round(silent),
    memoryMB: { before: before.total, peak: peak.total, largestProcess: peak.largest }, processes: { before: before.processes, peak: peak.processes },
    machineFreeMB: { before: free, least }, said: Object.fromEntries(texts),
  }, null, 2));
  if (short || answers.size < CONTACTS) process.exitCode = 1;
} finally { await stop(); }
