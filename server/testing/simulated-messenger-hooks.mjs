// Loaded with --import in fixtures when DMZ_TEST_SIMULATED_MESSENGER is a folder: another process plays the people of the
// simulated messenger (server/messengers/drivers/simulated.ts) of the server under test. Each line {channel, news} of
// <folder>/in.jsonl is written there once in each run of the server ({channel, be} says whose account the next connection is, {channel, approve} approves a template there, {channel, refuse} why the service lets go of it, null once it takes it again, and {channel, knows: {phone, id, conversation}} who has a phone, {channel, member: {id, name}} a group the account was already in), and what the bots sent is kept in <folder>/out.jsonl (the service's id of each, to be quoted by `news.replyTo`, in <folder>/ids.jsonl),
// one {channel, conversation, text, files, kinds, choices} a line. A file of `news.media` brings its bytes in `base64`. Nothing of the module itself changes. A process that is not the server
// loads it as a no-op, since it never loads the registry.
// With DMZ_TEST_MESSENGER_PROFILES there is also a kind of channel for each profile of messengers/testing/profiles.ts, and a
// line of in.jsonl may name its `kind`. While <folder>/die.json, {"write": "<part of the SQL>", "when": "before" | "after"},
// is there, the server is killed at the next write to messengers.db that has that part.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

const folder = process.env.DMZ_TEST_SIMULATED_MESSENGER;
if (folder) {
  const prepare = DatabaseSync.prototype.prepare, plan = `${folder}/die.json`;
  DatabaseSync.prototype.prepare = function prepared(sql) {
    const made = Reflect.apply(prepare, this, [sql]);
    if (!/\b(?:inbox|outbox|trigger_events|trigger_outages)\b/.test(sql) || /^\s*SELECT/i.test(sql)) return made;
    const run = made.run.bind(made);
    made.run = (...values) => {
      const at = existsSync(plan) ? JSON.parse(readFileSync(plan, "utf8")) : null, now = at !== null && sql.includes(at.write);
      if (now && at.when === "before") process.kill(process.pid, "SIGKILL");
      const done = run(...values);
      if (now) process.kill(process.pid, "SIGKILL");
      return done;
    };
    return made;
  };
  const profiles = process.env.DMZ_TEST_MESSENGER_PROFILES === "1";
  const target = new URL("../messengers/registry.ts", import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== target) return result;
      const own = String(result.source), only = "createRegistry([simulated, ";
      if (profiles && !own.includes(only)) throw new Error("The registry no longer lists its connections as this hook expects.");
      const listed = profiles ? own.replace(only, "createRegistry([simulated, ...Object.entries(testProfiles).map(([kind, can]) => ({ ...testCreate({ can, space: kind }), kind })), ") : own;
      return { ...result, source: `${listed}
${profiles ? 'import { createSimulated as testCreate } from "./drivers/simulated.ts";\nimport { PROFILES as testProfiles } from "./testing/profiles.ts";' : ""}
import { appendFileSync as testAppend, existsSync as testExists, readFileSync as testRead } from "node:fs";
{
  const folder = ${JSON.stringify(folder)}, seen = new Map<string, number>(), kindOf = new Map<string, string>();
  const service = (channel: string) => (driverOf(kindOf.get(channel) ?? "simulated") as typeof simulated).service(channel);
  let read = 0;
  setInterval(() => {
    if (!testExists(folder + "/in.jsonl")) return;
    const lines = testRead(folder + "/in.jsonl", "utf8").split("\\n").slice(0, -1);
    for (const line of lines.slice(read)) {
      const { channel, kind, news, be, knows, member, refuse, approve } = JSON.parse(line);
      if (kind) kindOf.set(channel, kind);
      if (be) { service(channel).be(be); continue; }
      if (approve) { service(channel).approve(approve); continue; }
      if (refuse !== undefined) { if (refuse === null) service(channel).accept(); else service(channel).refuse(refuse); continue; }
      if (member) { service(channel).member(member.id, member.name); continue; }
      if (knows) { service(channel).knows(knows.phone, knows); if (!seen.has(channel)) seen.set(channel, 0); continue; }
      const media = news.media?.map(({ base64, ...one }: { base64: string }) => ({ ...one, ref: service(channel).offer(Buffer.from(base64, "base64")) }));
      service(channel).write({ ...news, ...(media ? { media } : {}) });
      if (!seen.has(channel)) seen.set(channel, 0);
    }
    read = lines.length;
    for (const [channel, had] of seen) {
      const sent = service(channel).sent();
      for (const { conversation, text, media, choices, sentId } of sent.slice(had)) testAppend(folder + "/ids.jsonl", JSON.stringify({ id: sentId, text }) + "\\n"), testAppend(folder + "/out.jsonl", JSON.stringify({ channel, conversation, text, files: media ? [media.name] : [], kinds: media ? [media.kind] : [], choices: choices ?? [] }) + "\\n");
      seen.set(channel, sent.length);
    }
  }, 50).unref();
}
` };
    },
  });
}
