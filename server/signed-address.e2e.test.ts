// A signed address a bot hands over (2026-12-23-07) reaches the stored message and the model whole, and the tool's title
// and the logs masked. The real server with the fake engine.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import type { WireMessage } from "../shared/wire.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const VALUE = "Synthetic%2FValue9";
const ADDRESS = `https://files.example/a.csv?expires=60&signature=${VALUE}`;

it("keeps a signed address whole for the person and the model, and masks it in the tool's title and the logs", async () => {
  const fixture = await launchVerificationServer({
    ...process.env,
    FAKE_CLAUDE_REPLIES: JSON.stringify([`Your file: ${ADDRESS}`, "Second reply", "Third reply", "Fourth reply"]),
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: `curl -o a.csv "${ADDRESS}"` }, output: "saved", ok: true }]),
  });
  const control = async (args: string[]) => await runControlDmz(args, { env: fixture.auth!.env }) as any;
  try {
    const first = (await control(["new-bot", "--name", "Signed one"])).bot;
    const second = (await control(["new-bot", "--name", "Signed two"])).bot;
    const { channel } = await control(["new-channel", "--name", "Files", "--members", `${first.id},${second.id}`]);
    for (const text of ["@Signed one share the file", "@Signed two read what was shared"]) {
      await control(["send-channel", "--channel", channel.id, "--text", text]);
      expect((await control(["wait", "--channel", channel.id, "--timeout", "30"])).status).toBe("settled");
    }
    const threadId = channel.threadId ?? channel.activeTaskId;
    const response = await fixtureFetch(`${fixture.info.url}/api/threads/${threadId}/messages?limit=50`, {}, fixture.auth!);
    const { messages } = await response.json() as { messages: WireMessage[] };
    expect(messages.filter((row) => row.kind === "text" && row.role === "bot").map((row) => row.text)).toContain(`Your file: ${ADDRESS}`);
    const tool = messages.find((row) => row.tool?.summary?.startsWith("curl"))!.tool!;
    expect(tool.summary).toContain("signature=«redacted");
    expect(tool.summary).not.toContain(VALUE);

    expect(JSON.stringify(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).prompt)).toContain(ADDRESS);

    for (const log of ["events", "native"]) {
      const kept = readFileSync(join(fixture.info.dataDir, log, `${threadId}.ndjson`), "utf8");
      expect(kept, log).toContain("signature=«redacted");
      expect(kept, log).not.toContain(VALUE);
    }
  } finally { await fixture.close(); }
}, 120_000);
