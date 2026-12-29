// What the vault holds of the keys of each group, for the proof with a real account (2026-12-27-96). Security invariant:
// what leaves is the class of a key, how many, and a mark that tells one group from another; never a value, the address
// of a group or who writes there. Both databases are opened to be read only, so it runs beside a server.
// It is the operator's tool and not the server's: nothing under server/ imports it, so no route and no bot reaches it.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { MESSENGERS_DB_FILE, type MessengerDb } from "../server/messengers/db.ts";
import { groupOf } from "../server/messengers/drivers/whatsapp-qr-group-keys.ts";
import { createVault } from "../server/messengers/secrets.ts";
import { readSeal } from "../server/messengers/seal.ts";

const KINDS = ["sender-key", "message-secret"] as const;
const reading = (dataDir: string, file: string): DatabaseSync => {
  if (!existsSync(join(dataDir, file))) throw new Error(`${file} is not in that folder.`);
  return new DatabaseSync(join(dataDir, file), { readOnly: true });
};

export function groupKeysReport(dataDir: string): string[] {
  const db = reading(dataDir, MESSENGERS_DB_FILE);
  let identity: DatabaseSync | undefined;
  try {
    identity = reading(dataDir, "identity.db");
    const seal = readSeal(dataDir);
    if (!seal) throw new Error("The key of the messengers is missing or damaged.");
    // Parts past their time are still on disk until they are swept: asked as of the start of time, they are counted.
    const vault = createVault({ db, transaction: <T>(work: () => T): T => work(), ...seal, close() {} } satisfies MessengerDb, () => 0);
    const lines: string[] = [];
    let outside = 0;
    for (const row of db.prepare("SELECT DISTINCT channel FROM sessions ORDER BY channel").all()) {
      const channel = String(row.channel), session = vault.sessionOf(channel);
      const groups = new Map<string, Record<(typeof KINDS)[number], number>>();
      for (const kind of KINDS) for (const name of session.names(kind)) {
        const found = groupOf(name);
        if (!found) continue;
        const counts = groups.get(found.jid) ?? { "sender-key": 0, "message-secret": 0 };
        counts[found.kind]++;
        groups.set(found.jid, counts);
      }
      if (!groups.size) continue;
      // Only the account's own id is taken from the credential, to find the group as the server does.
      const creds = session.read(["creds/main"]).get("creds/main");
      const account = creds ? String((JSON.parse(creds.toString()) as { me?: { lid?: string } }).me?.lid ?? "").split(/[:@]/)[0] : "";
      lines.push(`canal ${channel}`);
      for (const [jid, counts] of groups) {
        const ref = seal.refOf(`conversation/${channel}`, `${account}/${jid}`);
        const id = db.prepare("SELECT conversation AS id FROM group_ids WHERE channel = ?1 AND ref = ?2 UNION ALL SELECT id FROM conversations WHERE channel = ?1 AND ref = ?2 LIMIT 1").get(channel, ref)?.id;
        const letIn = id !== undefined && identity.prepare("SELECT 1 FROM messenger_groups WHERE conversation = ? AND state = 'active'").get(String(id)) !== undefined;
        if (!letIn) outside++;
        lines.push(`  grupo ${seal.refOf("report/group", jid).slice(0, 8)} (${letIn ? "autorizado" : "não autorizado"}): ${KINDS.map((kind) => `${kind} ${counts[kind]}`).join(", ")}`);
      }
    }
    lines.push(`grupos não autorizados com chave no disco: ${outside}`);
    return lines;
  } finally {
    identity?.close();
    db.close();
  }
}
