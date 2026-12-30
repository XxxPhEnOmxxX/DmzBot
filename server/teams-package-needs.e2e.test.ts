// Import of a team file shows what it asks to have connected, and connects only with the yes to that list (2026-12-27-89, T12).
// The yes travels in the query: in the body it would be the file confirming itself.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("previews the list, refuses another one, and connects what was agreed to", async () => {
  const fixture = await launchVerificationServer(process.env);
  const call = async (path: string, body: unknown) => {
    const response = await fixtureFetch(`${fixture.info.url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, fixture.auth!);
    return { status: response.status, body: await response.json() as any };
  };
  const bots = () => JSON.parse(readFileSync(join(fixture.info.dataDir, "bots.json"), "utf8"));
  try {
    const file = JSON.parse(readFileSync(join(import.meta.dirname, "..", "shared", "package-fixtures", "full-team.v2.json"), "utf8"));
    file.package.agents[0].needs = ["web"];
    const name = file.package.agents[0].name, query = (needs: unknown) => `/api/teams/import?needs=${encodeURIComponent(JSON.stringify(needs))}`;
    const shown = await call("/api/teams/import?preview=1", file);
    expect(shown).toMatchObject({ status: 200, body: { preview: true, needs: [{ agent: "lead", name, needs: ["web"] }] } });
    expect((await call(query({ lead: ["web", "browser"] }), file)).status).toBe(409);
    // By bot, of the file's lead alone: the fixture has bots of its own.
    const leads = () => (bots() as any[]).filter((one) => one.installedPackage?.agentKey === "lead").map((one) => one.connections ?? []);
    expect((await call("/api/teams/import", { ...file, needs: { lead: ["web"] } })).status).toBe(201);
    await expect.poll(leads, { timeout: 15_000, message: "a yes inside the file is nobody's" }).toEqual([[]]);
    expect((await call(query({ lead: ["web"] }), file)).status).toBe(201);
    await expect.poll(leads, { timeout: 15_000 }).toEqual([["web"], []]);
    // What was not said yes to is written down for each of its bots, as asked by a package; the yes left nothing missing.
    const written = () => (JSON.parse(readFileSync(join(fixture.info.dataDir, "connection-requests.json"), "utf8")).requests as any[])
      .map((one) => [bots().find((bot: any) => bot.id === one.bot)?.installedPackage?.agentKey, one.item, one.origin]);
    expect(written()).toEqual([["lead", "web", "package"]]);
    // The template import keeps the same contract, through its own wiring.
    const source = { files: { "team.dmzbot.json": JSON.stringify(file) } };
    expect((await call("/api/share/import", source)).status).toBe(201);
    expect(written()).toEqual([["lead", "web", "package"], ["lead", "web", "package"]]);
    expect((await call("/api/share/import", { ...source, needs: { lead: ["web"] } })).status).toBe(201);
    await expect.poll(leads, { timeout: 15_000 }).toEqual([["web"], [], ["web"], []]);
    expect(written()).toHaveLength(2);
  } finally {
    await fixture.close();
  }
}, 600_000);
