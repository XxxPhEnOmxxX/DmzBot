import { expect, it } from "vitest";

import { CONNECTION_IDS } from "../../shared/connections.ts";
import { EVERYTHING, withEverything, withOnly } from "./bot-with-everything.ts";

it("gives a test's bot what it names, and says it in the bot's own field", () => {
  expect(withOnly({ name: "Cotador" }, "web", "browser")).toEqual({ name: "Cotador", connections: ["web", "browser"] });
  expect(withEverything({ name: "Cotador" })).toEqual({ name: "Cotador", connections: [...CONNECTION_IDS] });
});

it("hands each bot a list of its own", () => {
  withEverything({}).connections.pop();
  expect(EVERYTHING).toEqual(CONNECTION_IDS);
  expect(withEverything({}).connections).toEqual([...CONNECTION_IDS]);
});
