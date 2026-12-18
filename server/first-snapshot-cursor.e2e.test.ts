// Real server: a snapshot read before the live events stream opens, and the stream resumed from the snapshot's cursor.
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { openSse } from "./testing/sse.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("gives the snapshot's cursor, and a stream opened from it carries what changed after the snapshot", async () => {
  const fixture = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
  const { url } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(`${url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture.auth!);
    const result = await response.json() as any;
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result;
  };
  try {
    const { bot } = await runControlDmz(["new-bot", "--name", "Maus"], { env: fixture.auth!.env }) as { bot: { id: string } };
    const snapshot = await api("GET", "/api/bots?messages=200&tail=20");
    expect(snapshot.cursor).toMatch(/^[\w-]+:\d+$/);
    await api("POST", `/api/bots/${bot.id}/tasks`, { title: "After the snapshot" });

    const resumed = await openSse(`${url}/api/events?frames=thread&since=${encodeURIComponent(snapshot.cursor)}`, {}, { as: fixture.auth! });
    try {
      expect((await resumed.until((frame) => frame.kind === "hello")).resumed).toBe(true);
      const replayed = await resumed.until((frame) => frame.kind === "bot" && frame.bot.id === bot.id
        && frame.bot.tasks?.some((task: any) => task.title === "After the snapshot"));
      expect(replayed).toBeTruthy();
    } finally { resumed.close(); }

    const fresh = await api("GET", "/api/bots?messages=0");
    const atNow = await openSse(`${url}/api/events?frames=thread&since=${encodeURIComponent(fresh.cursor)}`, {}, { as: fixture.auth! });
    try {
      const hello = await atNow.until((frame) => frame.kind === "hello");
      expect(hello).toMatchObject({ resumed: true, cursor: fresh.cursor });
    } finally { atNow.close(); }
  } finally {
    await fixture.close();
  }
}, 120_000);
