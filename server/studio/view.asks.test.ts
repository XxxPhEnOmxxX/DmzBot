// Who the map tells that a bot waits for a connection (2026-12-27-89): who configures it, as its card does.
import { afterEach, describe, expect, it } from "vitest";

import { closeCompanies, studioCompany } from "../testing/studio-company.ts";

afterEach(closeCompanies);

describe("the requests of a bot on the map", () => {
  const read = () => studioCompany(1, { asks: () => 2 });
  const node = (view: Awaited<ReturnType<ReturnType<typeof read>["read"]>>, id: string) => view.nodes.find((one) => one.id === `bot:${id}`);

  it("are not told to who only talks to the bot", async () => {
    const { ids, readAs } = read();
    expect(node(await readAs("rui", "chat"), ids[0]!)).not.toHaveProperty("asks");
  });

  it("are told to its owner, and to who edits it by access", async () => {
    const world = read(), id = world.ids[0]!;
    expect(node(await world.read(), id)).toMatchObject({ asks: 2 });
    expect(node(await world.readAs("rui", "edit"), id)).toMatchObject({ asks: 2, items: "withheld" });
  });
});
