// The report of the group keys in the vault, for the proof with a real account (2026-12-27-96, P13b).
// The command is run as the user runs it, to see all that it prints.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, test } from "vitest";

import { openIdentityDb } from "../server/identity/db.ts";
import { openMessengers } from "../server/messengers/db.ts";
import { groupKeysReport } from "./messenger-group-keys-report.ts";
import { MESSENGERS_KEY_FILE } from "../server/messengers/seal.ts";
import { createVault } from "../server/messengers/secrets.ts";

const SECRET = "VALOR-QUE-NAO-SAI", MEMBER = "5511988887777", LET_IN = "5511999990000-1700000001@g.us", NOT_LET_IN = "120363000000000002@g.us";
const script = fileURLToPath(new URL("./messenger-group-keys.ts", import.meta.url));
let dir: string;

/** A vault with keys of two groups, one of them let in, and one secret of a direct conversation. */
function seed(): void {
  const messengers = openMessengers(dir), session = createVault(messengers).sessionOf("canal-1");
  const part = (name: string) => ({ name, value: Buffer.from(SECRET) });
  session.commit({ write: [
    { name: "creds/main", value: Buffer.from(JSON.stringify({ me: { id: "5511911112222:3@s.whatsapp.net", lid: "777000:3@lid" }, noiseKey: SECRET })) },
    part(`sender-key/${LET_IN}::${MEMBER}::0`), part(`sender-key/${LET_IN}::${MEMBER}::1`), part(`message-secret/${LET_IN}_ABC_${MEMBER}@lid`),
    part(`sender-key/${NOT_LET_IN}::${MEMBER}::0`), part(`message-secret/${MEMBER}@s.whatsapp.net_DEF`),
  ] });
  const ref = messengers.refOf("conversation/canal-1", `777000/${LET_IN}`);
  messengers.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed) VALUES ('grupo-interno', 'canal-1', ?, 'group', x'00')").run(ref);
  messengers.close();
  const identity = openIdentityDb(dir);
  identity.exec("PRAGMA foreign_keys = OFF");
  identity.prepare("INSERT INTO messenger_groups (id, channel, conversation, state, mode, responsible, created_at, updated_at) VALUES ('g', 'canal-1', 'grupo-interno', 'active', 'called', 'p', 1, 1)").run();
  identity.close();
}
// SQLite makes an empty journal and its index for whoever reads a database in WAL mode.
const files = () => readdirSync(dir).filter((name) => !name.endsWith("-shm")).sort()
  .map((name) => [name, readFileSync(join(dir, name)).toString("base64")]).filter(([name, held]) => !(name!.endsWith("-wal") && held === ""));

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-chaves-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

test("counts the keys of each group and says which one is let in, and writes nothing", () => {
  seed();
  const before = files(), lines = groupKeysReport(dir);
  assert.equal(lines.length, 4);
  assert.equal(lines[0], "canal canal-1");
  assert.ok(lines.some((line) => /^ {2}grupo [\w-]{8} \(autorizado\): sender-key 2, message-secret 1$/.test(line)), lines.join("\n"));
  assert.ok(lines.some((line) => /^ {2}grupo [\w-]{8} \(não autorizado\): sender-key 1, message-secret 0$/.test(line)), lines.join("\n"));
  assert.equal(lines[3], "grupos não autorizados com chave no disco: 1");
  assert.deepEqual(files(), before);
});

test("lets out no value, no name of who writes and no address", () => {
  seed();
  const run = spawnSync(process.execPath, ["--experimental-strip-types", script, "--data", dir], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /sender-key 2/);
  for (const hidden of [SECRET, Buffer.from(SECRET).toString("base64"), MEMBER, "g.us", "1700000001", "120363000000000002", "777000", "5511911112222"]) {
    assert.ok(!(run.stdout + run.stderr).includes(hidden), hidden);
  }
});

test("says so where there is no vault, and makes none", () => {
  assert.throws(() => groupKeysReport(dir), /messengers\.db/);
  assert.deepEqual(readdirSync(dir), []);
});

test("of a vault it cannot open, says that and no more", () => {
  seed();
  rmSync(join(dir, MESSENGERS_KEY_FILE));
  const run = spawnSync(process.execPath, ["--experimental-strip-types", script, "--data", dir], { encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.ok(!run.stderr.includes(SECRET) && !run.stderr.includes(MEMBER));
});

test("is the operator's alone: nothing of the server imports it", () => {
  const server = fileURLToPath(new URL("../server", import.meta.url));
  const files = readdirSync(server, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((file) => readFileSync(join(server, file), "utf8").includes("messenger-group-keys")), []);
});
