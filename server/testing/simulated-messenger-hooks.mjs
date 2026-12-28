// Loaded with --import in fixtures when DMZ_TEST_SIMULATED_MESSENGER is a folder: another process plays the people of the
// simulated messenger (server/messengers/drivers/simulated.ts) of the server under test. Each line {channel, news} of
// <folder>/in.jsonl is written there once in each run of the server ({channel, be} says whose account the next connection is), and what the bots sent is kept in <folder>/out.jsonl,
// one {channel, conversation, text, files, kinds, choices} a line. A file of `news.media` brings its bytes in `base64`. Nothing of the module itself changes. A process that is not the server
// loads it as a no-op, since it never loads the registry.
import { registerHooks } from "node:module";

const folder = process.env.DMZ_TEST_SIMULATED_MESSENGER;
if (folder) {
  const target = new URL("../messengers/registry.ts", import.meta.url).href;
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== target) return result;
      return { ...result, source: `${String(result.source)}
import { appendFileSync as testAppend, existsSync as testExists, readFileSync as testRead } from "node:fs";
{
  const folder = ${JSON.stringify(folder)}, seen = new Map<string, number>();
  let read = 0;
  setInterval(() => {
    if (!testExists(folder + "/in.jsonl")) return;
    const lines = testRead(folder + "/in.jsonl", "utf8").split("\\n").slice(0, -1);
    for (const line of lines.slice(read)) {
      const { channel, news, be } = JSON.parse(line);
      if (be) { simulated.service(channel).be(be); continue; }
      const media = news.media?.map(({ base64, ...one }: { base64: string }) => ({ ...one, ref: simulated.service(channel).offer(Buffer.from(base64, "base64")) }));
      simulated.service(channel).write({ ...news, ...(media ? { media } : {}) });
      if (!seen.has(channel)) seen.set(channel, 0);
    }
    read = lines.length;
    for (const [channel, had] of seen) {
      const sent = simulated.service(channel).sent();
      for (const { conversation, text, media, choices } of sent.slice(had)) testAppend(folder + "/out.jsonl", JSON.stringify({ channel, conversation, text, files: media ? [media.name] : [], kinds: media ? [media.kind] : [], choices: choices ?? [] }) + "\\n");
      seen.set(channel, sent.length);
    }
  }, 50).unref();
}
` };
    },
  });
}
