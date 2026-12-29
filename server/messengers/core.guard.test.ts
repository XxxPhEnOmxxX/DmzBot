// The core decides by what a connection declares, never by which service it is (ADR 0035, item 2), and names neither a
// service nor a trade.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { TRADE_WORDS } from "../event-channels/testing/trade-words.ts";
import { kinds } from "./registry.ts";

const SERVICES = [...new Set([...kinds, "telegram", "whatsapp"])].join("|");
const IMPORTS = /^(?:import|export)\b[^;]*?\bfrom\s*["'][^"']+["'];?/gm;
const NAMED = new RegExp(`(["'\`])(?:(?!\\1)[^\\n])*(?:${SERVICES})(?:(?!\\1)[^\\n])*\\1`, "gi");
const FROM_A_CONNECTION = /\bfrom\s*["'][^"']*\/drivers\/[^"']+["']/g;
/** A message handed to a connection, by a call or by taking its `send` out. */
const SENDS = /\bsend\s*\(|\.send\b|\{[^{}\n]*\bsend\b[^{}\n]*\}\s*=/;
const BORROWED_NAME = /w[a]ha/i;

const namesAService = (text: string): string[] => text.replace(IMPORTS, "").match(NAMED) ?? [];

const all = readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"))
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
const core = all.filter((file) => !/^(?:drivers|testing)\//.test(file));
const read = (file: string) => readFileSync(join(import.meta.dirname, file), "utf8");

describe("the core of the messengers", () => {
  it("compares no kind outside the folder of the connections", () => {
    expect(core.length).toBeGreaterThan(2);
    expect(core.flatMap((file) => namesAService(read(file)).map((found) => `${file}: ${found}`))).toEqual([]);
  });

  it("reaches a connection only through the registry", () => {
    expect(core.filter((file) => read(file).match(FROM_A_CONNECTION))).toEqual(["registry.ts"]);
  });

  it("sends only from the outbox, where what may leave is checked", () => {
    expect(core.filter((file) => file !== "driver.ts" && SENDS.test(read(file)))).toEqual(["outbox.ts"]);
    const server = join(import.meta.dirname, "..");
    const outside = readdirSync(server, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/")).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("messengers/"));
    expect(outside.filter((file) => /\bMessengerConnection\b|\bconnectionOf\([^)]*\)\s*[?!]?\./.test(readFileSync(join(server, file), "utf8")))).toEqual([]);
    for (const text of ["connection.send(message)", "await send(message)", "const { send } = connection", "connection?.send(one)", "const out = connection.send;"]) expect(SENDS.test(text), text).toBe(true);
    for (const text of ["sender(message)", "resend", "sending.add(one)", "sendId(x)"]) expect(SENDS.test(text), text).toBe(false);
  });

  it("Security: gives what a session keeps, copies of what was sent included, to its connection alone: no search, export or backup reads it", () => {
    expect(core.filter((file) => /\.sessionOf\b/.test(read(file)))).toEqual(["supervisor.ts"]);
    const server = join(import.meta.dirname, ".."), readers = readdirSync(server, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("messengers/") && /\/messengers\/(?:db|secrets)\.ts["']/.test(readFileSync(join(server, file), "utf8")));
    expect(readers).toContain("host/messenger-host.ts");
    expect(readers.filter((file) => /search|export|backup/.test(file))).toEqual([]);
  });

  it("names no trade, connections included", () => {
    expect(all.flatMap((file) => read(file).split("\n").filter((line) => TRADE_WORDS.test(line)).map((line) => `${file}: ${line.trim()}`))).toEqual([]);
  });

  it("does not say the name of the project whose rules it follows, in code or in text", () => {
    const texts = ["en", "pt-br"].map((language) => join(import.meta.dirname, `../../src/locales/${language}.json`));
    expect([...all.map((file) => join(import.meta.dirname, file)), ...texts].filter((file) => BORROWED_NAME.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  it("would be caught", () => {
    for (const text of ['if (channel.kind === "simulated")', "case 'telegram':", 'kind.startsWith("whatsapp")', '["whatsapp-qr"].includes(kind)', "kind === `simulated`", 'import { a } from "./a.ts";\nif (kind === "telegram") a();']) expect(namesAService(text), text).toHaveLength(1);
    for (const text of ['import { simulated } from "./drivers/simulated.ts";', 'if (message.is === "edit")', "driver.can.starts"]) expect(namesAService(text), text).toEqual([]);
    expect('import { simulated } from "./drivers/simulated.ts";'.match(FROM_A_CONNECTION)).toHaveLength(1);
  });
});
