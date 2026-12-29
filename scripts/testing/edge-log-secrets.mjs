// The parts of edge-log-secrets.sh that speak HTTP and read the log. Privacy: the secrets are made here, for one run, and
// stay in this process: never in an argument or a file, and out of everything it prints.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const ATTACK = "%3Cscript%3Ealert(1)%3C%2Fscript%3E";
const BLOCKED = "WAF rule violation detected";
/** A part of a secret is one too: the WAF cuts what it quotes. */
const HEAD = 12;

/** Each request: what it must be answered, and the address its line of a blocked request must have. */
export function requests(secret) {
  return [
    { route: "/hooks/*", method: "POST", path: `/hooks/wh_teste/${secret("/hooks/*")}?x=${ATTACK}`, status: 403, logged: "/hooks/wh_teste/redacted" },
    { route: "/p/*", path: `/p/${secret("/p/*")}?x=${ATTACK}`, status: 403, logged: "/p/redacted" },
    ...["code", "state", "ticket"].flatMap((name) => [
      { route: `?${name}=`, path: `/?${name}=${secret(`?${name}=`)}&x=${ATTACK}`, status: 403, logged: `/?${name}=redacted` },
      { route: `?${name}= itself the attack`, path: `/?${name}=${secret(`?${name}= itself the attack`)}${ATTACK}`, status: 403, logged: `/?${name}=redacted` },
    ]),
    { route: "/api/* with ?code=", path: `/api/x?code=${secret("/api/* with ?code=")}&x=${ATTACK}`, status: 200 },
    { route: "the body of a hook", method: "POST", path: "/hooks/wh_corpo", body: "x=<script>alert(1)</script>", status: 200 },
    // Controls: where the address has no secret, the rules go on saying what they matched.
    { route: "no secret", path: `/?control=page&x=${ATTACK}`, status: 403, logged: "/?control=page", says: "control=page" },
    { route: "/api/* with no secret", path: `/api/x?control=api&x=${ATTACK}`, status: 200, says: "control=api" },
  ];
}

/** Every string of a log line with the field it is in; the whole line when it is not JSON. */
function* strings(line) {
  let entry;
  try { entry = JSON.parse(line); } catch { yield ["a line that is not JSON", line]; return; }
  const walk = function* (value, at) {
    if (typeof value === "string") yield [at, value];
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) {
      yield [`the name of a field in ${at || "the line"}`, key];
      yield* walk(inner, at ? `${at}>${Array.isArray(value) ? "[]" : key}` : key);
    }
  };
  yield* walk(entry, "");
}
const ruleOf = (text) => /\[id "(\d+)"\]/u.exec(text)?.[1];
/** Where each secret was written, by route and field, with the rule that wrote it when it names one. */
export function leaks(lines, secrets) {
  const found = new Map();
  for (const line of lines) for (const [field, text] of strings(line)) for (const [route, secret] of secrets) {
    if (!text.includes(secret.slice(0, HEAD))) continue;
    const at = `${route}: ${ruleOf(text) ? `a rule's message, in ${field}` : field}`, rules = found.get(at) ?? new Set();
    if (ruleOf(text)) rules.add(ruleOf(text));
    found.set(at, rules);
  }
  return [...found].map(([at, rules]) => (rules.size ? `${at} (rules ${[...rules].sort().join(", ")})` : at));
}
/** What the run needs to prove anything: the lines the requests must leave. */
export function missing(lines, asked) {
  const entries = lines.flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  return asked.flatMap(({ route, logged, says }) => [
    ...(logged && !entries.some(({ msg, uri }) => msg === BLOCKED && typeof uri === "string" && uri.startsWith(logged)) ? [`${route}: no line of a blocked request at ${logged}`] : []),
    ...(says && !lines.some((line) => [...strings(line)].some(([, text]) => ruleOf(text) && text.includes(says))) ? [`${route}: no message of a rule`] : []),
  ]);
}

/** The text with every secret taken out, one cut short included. */
export const hide = (text, secrets) => [...secrets.values()].reduce((left, secret) => left.replace(new RegExp(`${secret.slice(0, HEAD)}[0-9a-f]*`, "gu"), "[secret]"), text);

function upstream(folder) {
  for (const name of ["http.sock", "hooks.sock"]) createServer((asked, answer) => { asked.resume(); asked.on("end", () => answer.end("ok")); }).listen(join(folder, name));
}

const send = (port, { method = "GET", path, body }) => new Promise((resolve, reject) => {
  // The edge makes its own certificate for localhost.
  const asked = request({ host: "127.0.0.1", port, servername: "localhost", rejectUnauthorized: false, method, path, timeout: 10_000,
    headers: { host: "localhost", accept: "*/*", "user-agent": "Mozilla/5.0", ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {}) } },
  (answer) => { answer.resume(); answer.on("end", () => resolve(answer.statusCode)); });
  asked.on("timeout", () => asked.destroy(new Error("no answer in time")));
  asked.on("error", reject);
  asked.end(body);
});
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function* filesOf(folder) {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name), stat = lstatSync(path);
    if (stat.isDirectory()) yield* filesOf(path);
    else if (stat.isFile()) yield path;
  }
}

async function check(box, port) {
  const secrets = new Map(), asked = requests((route) => { const made = randomBytes(24).toString("hex"); secrets.set(route, made); return made; });
  const hidden = (text) => hide(text, secrets);
  const failed = [];
  for (let tries = 0; ; tries++) {
    try { await send(port, { path: "/api/health" }); break; } catch (error) {
      if (tries === 60) { console.error(`The edge never answered: ${error.code ?? error.message}`); return 2; }
      await wait(500);
    }
  }
  for (const one of asked) {
    const status = await send(port, one).catch((error) => error.code ?? error.message);
    if (status !== one.status) failed.push(`${one.route}: answered ${status}, not ${one.status}`);
  }
  const log = () => execFileSync("sh", ["-c", "docker logs \"$1\" 2>&1", "sh", box], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).split("\n").filter(Boolean);
  for (let tries = 0; missing(log(), asked).length && tries < 20; tries++) await wait(500);
  // What the last request still has to write.
  await wait(2_000);
  const lines = log(), found = leaks(lines, secrets);
  failed.push(...missing(lines, asked));

  // Its volumes are no part of the container's own files.
  const copy = mkdtempSync(join(tmpdir(), "dmz-edge-files-"));
  try {
    execFileSync("sh", ["-c", "docker export \"$1\" | tar -x -C \"$2\" --exclude=dev --exclude=proc --exclude=sys --no-same-owner --no-same-permissions", "sh", box, copy]);
    for (const volume of ["data", "config"]) execFileSync("docker", ["cp", "-q", `${box}:/${volume}`, join(copy, `volume-${volume}`)]);
    for (const path of filesOf(copy)) {
      const bytes = readFileSync(path);
      for (const [route, secret] of secrets) if (bytes.includes(secret.slice(0, HEAD))) found.push(`${route}: the file ${relative(copy, path)}`);
    }
  } finally { rmSync(copy, { recursive: true, force: true }); }

  console.log(`${asked.length} requests, ${lines.length} lines of log.`);
  for (const one of found) console.log(`SECRET WRITTEN  ${one}`);
  for (const one of failed) console.log(`CONTROL FAILED  ${one}`);
  // Some of the lines behind it, with the secrets taken out.
  const written = lines.filter((line) => hidden(line) !== line);
  if (found.length || failed.length) for (const line of (written.length ? written : lines).slice(0, 12)) console.log(`  ${hidden(line).slice(0, 700)}`);
  if (failed.length) return 2;
  console.log(found.length ? "The log of the edge has secrets of an address." : "No secret of an address was written.");
  return found.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , verb, ...rest] = process.argv;
  if (verb === "upstream") upstream(rest[0]);
  else if (verb === "check") process.exitCode = await check(rest[0], Number(rest[1]));
  else { console.error("usage: edge-log-secrets.mjs upstream DIR | check CONTAINER PORT"); process.exitCode = 2; }
}
