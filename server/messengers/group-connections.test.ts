import { expect, it } from "vitest";

import { createBotConnections, createConnectionView } from "./group-connections.ts";

const TOOLS = [
  { name: "report", annotations: { readOnlyHint: true } }, { name: "wipe", annotations: { destructiveHint: true } }, { name: "save", description: "x" },
  { name: "hidden", annotations: { readOnlyHint: true }, _meta: { ui: { visibility: ["app"] } } }, { name: 7 },
];
type Answer = "opens" | "refused" | "breaks" | "hangs";
function fixture(servers: Record<string, Answer>, classes: Record<string, "read" | "write"> = {}) {
  const closed: string[] = [];
  const of = createBotConnections({
    namesOf: () => Object.keys(servers), classesOf: () => classes, waitMs: 20,
    open: (_bot, name) => ({
      opened: (async () => {
        if (servers[name] === "refused") return { ok: false, reason: "not-connected", label: name } as const;
        return { ok: true, server: { label: name, call: async () => { throw new Error("nothing is called"); }, tools: async () => { if (servers[name] === "breaks") throw new Error("x"); return servers[name] === "hangs" ? new Promise<never>(() => {}) : TOOLS as never; } } } as const;
      })(),
      close: () => { closed.push(name); },
    }),
  });
  return { view: createConnectionView(of), closed };
}

it("tells what each connection reads and does as a call to it will judge it, and closes what it opened", async () => {
  const { view, closed } = fixture({ crm: "opens" });
  expect(await view("sales")).toEqual([{ connection: "crm", reads: ["report"], acts: ["wipe", "save"] }]);
  expect(closed).toEqual(["crm"]);
  expect(await fixture({ crm: "opens" }, { save: "read", report: "write" }).view("sales"), "a person decided").toEqual([{ connection: "crm", reads: ["save"], acts: ["report", "wipe"] }]);
});

it("says that it does not know what one reads when it is not connected, breaks or takes too long, and shows the others", async () => {
  const { view, closed } = fixture({ a: "refused", b: "breaks", c: "hangs", d: "opens" });
  expect((await view("sales")).map(({ connection, reads }) => [connection, reads])).toEqual([["a", null], ["b", null], ["c", null], ["d", ["report"]]]);
  expect(closed.sort()).toEqual(["a", "b", "c", "d"]);
});
