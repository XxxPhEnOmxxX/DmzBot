// What one message of someone outside gets a bot to send back (2026-12-27-97): the notice and one result, however many
// times the bot hands the work on again; on a real server with a scripted engine and the simulated service.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { withOnly } from "./testing/bot-with-everything.ts";
import { startIdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 120_000, interval: 200 };

describe.each([false, true])("a bot that hands work on again and again, single line %s", (singleLine) => {
  it("sends the contact the notice and one result for each message of theirs", async () => {
    const folder = mkdtempSync(join(tmpdir(), "dmz-messenger-repass-")), at = (name: string) => join(folder, name);
    writeFileSync(at("plan.json"), "{}");
    const server = await startIdentityServer({ NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, FAKE_CLAUDE_ROOM_PLAN: at("plan.json") }, { features: { singleLine } });
    try {
      const ids: Record<"sales" | "scale", string> = { sales: "", scale: "" };
      for (const name of ["sales", "scale"] as const) ids[name] = ((await server.answer("POST", "/api/bots", server.ownerCookie(), {}, withOnly({ name, visibility: "everyone" }, "teamwork"))) as { body: { bot: { id: string } } }).body.bot.id;
      server.cookieFor(["connectors.manage", "bots.trust", "bots.manage"]);
      const hand = (message: string, again = true) => [{ arguments: { bot_ids: [ids.scale], message, ...(again ? { rework: true } : {}) } }];
      writeFileSync(at("plan.json"), JSON.stringify({
        [ids.scale]: { script: [{ key: "b", match: [], repeat: true, reply: "found it" }] },
        [ids.sales]: { script: [
          { key: "first", match: ["how heavy"], steps: hand("WEIGH", false), reply: "Round 0." },
          ...[1, 2, 3, 4, 5].map((n) => ({ key: `r${n}`, match: ["found it"], steps: hand(`WEIGH ${n}`), reply: `Round ${n}.` })),
          { key: "end", match: ["found it"], reply: "Done." },
          { key: "next", match: ["and the colour"], reply: "Red." },
        ] },
      }));
      let channel = "";
      await server.restart(() => server.database((db) => {
        const by = String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id);
        const messengers = createMessengers(db, createOrg(db).read);
        messengers.judgeWith({ bot: (id) => ({ name: id, owner: null, own: false }), ownBotOf: () => undefined, gaps: () => ({}) });
        const { id, revision } = messengers.add(by, { kind: "simulated", name: "office", place: { at: "company" }, default: { bot: ids.sales } }), link = messengers.linksOf(id)[0]!.id;
        messengers.changeLink(by, id, revision, link, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
        channel = messengers.change(by, id, revision + 1, { on: true }).id;
      }));
      const out = () => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((line) => (JSON.parse(line) as { text: string }).text);
      const writes = (text: string) => appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "lia", kind: "direct" }, from: { id: "lia", name: "Lia" }, text } })}\n`);
      const ran = (key: string) => existsSync(at("plan.json.evidence.jsonl")) && readFileSync(at("plan.json.evidence.jsonl"), "utf8").includes(`"planKey":"${key}"`);
      writes("how heavy is it?");
      await vi.waitFor(() => { expect(ran("end"), server.output().slice(-2_000)).toBe(true); }, WAIT);
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      expect(out()).toEqual(["Round 0.", "Round 1."]);
      writes("and the colour?");
      await vi.waitFor(() => { expect(out(), server.output().slice(-2_000)).toEqual(["Round 0.", "Round 1.", "Red."]); }, WAIT);
    } finally {
      await server.stop();
      rmSync(folder, { recursive: true, force: true });
    }
  }, 300_000);
});
