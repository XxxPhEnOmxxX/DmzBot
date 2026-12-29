// What the Studio's reading asks of the disk and of the database for each bot nobody has open (2026-12-27-85). Counted, not
// timed: the count is the same on a busy machine.
import fs, { rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { StatementSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioView } from "../../shared/studio.ts";
import { closeCompanies, studioCompany } from "../testing/studio-company.ts";
import { setSkillEnabled } from "../skills.ts";
import { workspaceDir } from "../workspace.ts";

const DISK = ["readFileSync", "readdirSync", "statSync", "lstatSync", "fstatSync", "existsSync", "openSync", "realpathSync"] as const;
afterEach(() => { vi.restoreAllMocks(); syncBuiltinESMExports(); closeCompanies(); });

/** How many calls `work` makes, and which skill texts it reads. */
async function counted(work: () => Promise<unknown>): Promise<{ disk: number; skills: number; sql: number }> {
  const disk = DISK.map((name) => vi.spyOn(fs, name)), sql = (["get", "all", "run"] as const).map((name) => vi.spyOn(StatementSync.prototype, name));
  syncBuiltinESMExports();
  try {
    await work();
    const calls = disk.flatMap((spy) => spy.mock.calls as unknown[][]);
    return { disk: calls.length, skills: calls.filter(([path]) => String(path).endsWith("SKILL.md")).length, sql: sql.reduce((sum, spy) => sum + spy.mock.calls.length, 0) };
  } finally {
    for (const spy of [...disk, ...sql]) spy.mockRestore();
    syncBuiltinESMExports();
  }
}

const names = (view: StudioView) => [
  ...view.items.filter(({ holder }) => holder.startsWith("bot:")).map(({ id, name }) => [id, name]),
  ...view.nodes.flatMap(({ id, has }) => Object.entries(has ?? {}).flatMap(([family, all]) => all.map((one) => (typeof one === "string" ? [`${id}/${family}/${one}`, one] : [`${id}/${family}/${one[1]}`, one[0]])))),
].sort(([a], [b]) => (a! < b! ? -1 : 1));

describe("a bot nobody has open", () => {
  it.each([false, true])("costs few calls to the disk, no skill read and no query (with the library, routines and links: %s)", async (whole) => {
    const of = async (bots: number) => { const { read } = studioCompany(bots, { whole }); await read(new Set()); return counted(() => read(new Set())); };
    const few = await of(20), more = await of(60), each = (what: keyof typeof few) => (more[what] - few[what]) / 40;
    console.info(`studio work per closed bot (whole: ${whole}): ${each("disk")} disk, ${each("skills")} skill files, ${each("sql")} queries; the rest ${few.disk - 20 * each("disk")} and ${few.sql - 20 * each("sql")}`);
    expect(each("disk")).toBeLessThanOrEqual(whole ? 14 : 8);
    expect(each("skills")).toBe(0);
    expect(each("sql")).toBe(0);
  }, 60_000);

  it("says the same names as when it is open, also of a skill changed on the disk or gone from it", async () => {
    const { ids, read } = studioCompany(2, { whole: true }), at = (skill: string) => join(workspaceDir(ids[0]!), "skills", skill);
    const states = (view: StudioView) => [0, 1].map((one) => view.items.find(({ id }) => id === `bot:${ids[0]}/skill/conferencia-de-pedidos-${one}`)?.state);
    for (const one of [0, 1]) setSkillEnabled(ids[0]!, `conferencia-de-pedidos-${one}`, true);
    expect(states(await read())).toEqual([undefined, undefined]);
    writeFileSync(join(at("conferencia-de-pedidos-0"), "SKILL.md"), "changed");
    rmSync(at("conferencia-de-pedidos-1"), { recursive: true });
    const whole = await read(), closed = await read(new Set());
    expect(closed.items.filter(({ holder }) => holder.startsWith("bot:"))).toEqual([]);
    expect(names(closed)).toEqual(names(whole));
    // The mark that it changed is the item's, which comes when the bot is opened.
    expect(states(whole)).toEqual(["off", "off"]);
    expect((await read(new Set([`bot:${ids[0]}`]))).items.filter(({ holder }) => holder === `bot:${ids[0]}`)).toEqual(whole.items.filter(({ holder }) => holder === `bot:${ids[0]}`));
  });
});
