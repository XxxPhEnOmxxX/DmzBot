// How big and how slow the Studio's reading gets (2026-12-27-85, F13). The size is what the test holds; the time swings with the machine, so it is only printed, and
// only when asked for: STUDIO_TIMES=1.
import { afterEach, expect, it } from "vitest";

import { closeCompanies, ITEMS, studioCompany } from "../testing/studio-company.ts";

const MB = 1_000_000;
afterEach(closeCompanies);

/** The branches a person has open at once, more than fit on a screen. */
const OPEN = 20;
// The bots that, with a group for each ten, the company and the reader, make about 30, 300 and 1,200 nodes; and the 300 bots
// the target of the spec speaks of.
it.each([[25, 0.2 * MB], [270, MB], [300, MB], [1_090, 2 * MB]])("reads %i bots with 20 items each, 20 of them open, in at most %i bytes", async (bots, most) => {
  const { read } = studioCompany(bots), closed = await read(new Set());
  const all = closed.nodes.filter((node) => node.kind === "bot"), open = new Set(all.slice(0, OPEN).map(({ id }) => id)), view = await read(open);
  expect(view.unavailable).toEqual([]);
  expect(all).toHaveLength(bots);
  expect(view.items.filter((item) => item.holder.startsWith("bot:"))).toHaveLength(OPEN * ITEMS);
  expect(view.nodes.reduce((sum, { has }) => sum + Object.values(has ?? {}).flat(1).length, 0)).toBeGreaterThanOrEqual((bots - OPEN) * ITEMS);
  const size = (one: unknown) => Buffer.byteLength(JSON.stringify(one)), bytes = size(view);
  if (process.env.STUDIO_TIMES) {
    const times: number[] = [];
    for (let turn = 0; turn < 12; turn++) { const at = performance.now(); JSON.stringify(await read(open)); times.push(performance.now() - at); }
    times.sort((a, b) => a - b);
    console.info(`studio ${view.nodes.length} nodes: ${bytes} bytes (all closed ${size(closed)}), median ${times[6]!.toFixed(0)} ms, slowest ${times.at(-1)!.toFixed(0)} ms`);
  }
  expect(bytes).toBeLessThanOrEqual(most);
}, 120_000);

it("reads 300 bots and 2,000 people in no group, each on three channels and all of them closed, in at most a megabyte", async () => {
  const { read } = studioCompany(300, { people: 2_000 }), view = await read(new Set()), size = (one: unknown) => Buffer.byteLength(JSON.stringify(one));
  const people = view.nodes.filter((node) => node.kind === "person");
  expect([view.unavailable, people.length, view.items.filter((item) => item.holder.startsWith("person:")).map((item) => item.name)]).toEqual([[], 2_001, ["web", "Atendimento", "Compras", "Suporte interno"]]);
  expect(people.filter((node) => node.counts?.["person-channel"] === 4)).toHaveLength(2_000);
  expect(view.places.every((place) => place.order !== undefined)).toBe(true);
  const bytes = size(view);
  if (process.env.STUDIO_TIMES) console.info(`studio 2,000 people: ${bytes} bytes; ${size(people)} of their nodes, ${size(view.places.filter((place) => place.node.startsWith("person:")))} of their places; all open ${size(await read())}`);
  expect(bytes).toBeLessThanOrEqual(MB);
}, 120_000);
