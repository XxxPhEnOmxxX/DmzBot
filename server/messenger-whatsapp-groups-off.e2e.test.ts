// WhatsApp by QR code as shipped takes part in no group (messengers/registry.ts, answer 5 of 31/12): with the account put
// in one and written to there, on a real server, nothing of it is kept, nothing is said there and no bot answers.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { FakePhone } from "./messengers/testing/fake-whatsapp.ts";
import { startWhatsApp, type WhatsAppServer } from "./messengers/testing/whatsapp-qr-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const WAIT = { timeout: 60_000, interval: 150 };
const OURS: FakePhone = { phone: "5511900000001", lid: "90000000000001" };
const MEMBER = { phone: "5511911111102", lid: "91111111111102" }, ELSE = { phone: "5511911111105", lid: "91111111111105" };
const GROUP = "120363000000000001@g.us";
let whatsapp: WhatsAppServer, server: IdentityServer, boss: string;

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = (await server.answer(method, path, boss, {}, body)) as { status: number; body: any };
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };

beforeAll(async () => {
  whatsapp = await startWhatsApp();
  server = await startIdentityServer(whatsapp.env);
  boss = server.ownerCookie();
}, 240_000);
afterAll(async () => { await server?.stop(); await whatsapp?.close(); });

it("keeps nothing of a group and says nothing there", async () => {
  await studio({ op: "add_channel", kind: "whatsapp-qr", name: "Front", place: { at: "company" }, bot: { own: true } });
  const { id, revision } = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
  const view = await ok("GET", `/api/messengers/${id}`) as Any;
  expect(view.gaps).toMatchObject({ groups: "no-groups" });
  await ok("POST", `/api/messengers/${id}/connect`, { revision, fields: {}, accept: true });
  let qr = "";
  await vi.waitFor(async () => { const { step } = await ok("GET", `/api/messengers/${id}/pairing`); expect(step?.show, server.output().slice(-2_000)).toBe("qr"); qr = String(step.value); }, WAIT);
  expect(whatsapp.fake.scan(qr, OURS)).toBe(true);
  await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${id}`)).toMatchObject({ state: "on" }); }, WAIT);
  await vi.waitFor(() => { expect(whatsapp.fake.connected()).toBe(true); }, WAIT);

  const member = whatsapp.fake.person(MEMBER.phone, MEMBER.lid, "Oriel");
  whatsapp.fake.group(GROUP, [`${MEMBER.lid}@lid`], "Harbour crew");
  whatsapp.fake.addAccount(GROUP, `${MEMBER.lid}@lid`);
  const said = await member.writeIn(GROUP, "hello all");
  // Whoever writes directly and is linked to nobody is told so: by then what came before was dealt with.
  await whatsapp.fake.person(ELSE.phone, ELSE.lid, "Else").write("is anyone there");
  await vi.waitFor(() => { expect(whatsapp.fake.sent.map(({ to }) => to), server.output().slice(-2_000)).toContain(`${ELSE.lid}@lid`); }, WAIT);
  await vi.waitFor(() => { expect(whatsapp.fake.confirmations.map((one) => one.id)).toContain(said); }, WAIT);
  await new Promise((resolve) => setTimeout(resolve, 2_000));

  expect(whatsapp.fake.sent.filter(({ to }) => to === GROUP)).toEqual([]);
  expect(existsSync(server.dumpPath), "no engine was called").toBe(false);
  const db = new DatabaseSync(join(dirname(server.dumpPath), "messengers.db"), { readOnly: true });
  try {
    expect(db.prepare("SELECT kind, count(*) AS n FROM conversations GROUP BY kind").all().map((row) => ({ ...row }))).toEqual([{ kind: "direct", n: 1 }]);
    for (const table of ["group_ids", "group_members"]) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
  } finally { db.close(); }
});
