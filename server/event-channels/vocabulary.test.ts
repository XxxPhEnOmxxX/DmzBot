import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { TRADE_WORDS } from "./testing/trade-words.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const files = readdirSync(here, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("testing")).map((file) => join(here, file));

describe("the words of an event channel's code", () => {
  it("name no trade, guides included", () => {
    const all = [...files, ...["event-channel", "event-channel-edits"].map((name) => fileURLToPath(new URL(`../../shared/${name}.ts`, import.meta.url)))];
    const found = all.flatMap((file) => readFileSync(file, "utf8").split("\n").filter((line) => TRADE_WORDS.test(line)).map((line) => `${file}: ${line.trim()}`));
    expect(found).toEqual([]);
    expect(files.length).toBeGreaterThan(0);
  });

  it("would be caught", () => {
    for (const text of ["the ticket", "Fila de atendimento", "um cliente", "chatpro"]) expect(TRADE_WORDS.test(text), text).toBe(true);
    for (const text of ["subject", "assunto", "destino"]) expect(TRADE_WORDS.test(text), text).toBe(false);
  });
});
