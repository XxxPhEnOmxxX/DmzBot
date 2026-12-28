import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { cleanOutput } from "./printed-output.ts";
import { addHeldSecretScrubber } from "./redact.ts";

const KEY = `sk-ant-${"a1B2".repeat(8)}`, TELEGRAM = [String(123456789), "Ab_9-".repeat(7)].join(":");

function stream() {
  const got: { chunk: unknown; rest: unknown[] }[] = [];
  const target = { write: (chunk: unknown, ...rest: unknown[]) => { got.push({ chunk, rest }); return false; } };
  cleanOutput(target as never);
  return { got, target };
}
/** A process that prints as the server does, from the first module on. */
const run = (code: string) => spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `import ${JSON.stringify(new URL("./printed-output-on.ts", import.meta.url).href)};\n${code}`], { encoding: "utf8", env: { PATH: process.env.PATH, SHOWN: KEY, BOT: TELEGRAM } });

describe("what the server prints", () => {
  it("loses the value of a secret, however it is printed", () => {
    const { stdout, stderr } = run(`
      console.log("key " + process.env.SHOWN); console.info({ token: process.env.SHOWN }); console.warn("at %s", "https://api.telegram.org/bot" + process.env.BOT + "/getMe");
      console.error("failed", new Error("upstream said Bearer " + process.env.SHOWN, { cause: new Error(process.env.BOT) }));
      process.stdout.write("direct " + process.env.SHOWN + "\\n"); process.stderr.write(Buffer.from("bytes " + process.env.SHOWN + "\\n"));`);
    expect(stdout + stderr).not.toContain(KEY);
    expect(stdout + stderr).not.toContain(TELEGRAM);
    expect(stdout).toContain(`key «redacted ${KEY.length} chars»\n`);
    expect(stdout).toContain("direct «redacted");
    expect(stderr).toContain("https://api.telegram.org/bot«redacted");
    expect(stderr).toContain("bytes «redacted");
  });

  it("keeps an error's stack, line by line", () => {
    const code = `const error = new Error("could not open Bearer " + process.env.SHOWN, { cause: new TypeError("fetch failed") }); error.code = "ENOENT"; function openTheFile() { console.error("start failed:", error); } openTheFile();`;
    const clean = run(code).stderr, raw = spawnSync(process.execPath, ["--input-type=module", "-e", `\n${code}`], { encoding: "utf8", env: { PATH: process.env.PATH, SHOWN: KEY } }).stderr;
    expect(raw).toContain(KEY);
    expect(raw).toMatch(/\n\s+at .*\n[^]*\[cause\]: TypeError: fetch failed\n\s+at /);
    expect(clean).toBe(raw.replaceAll(KEY, `«redacted ${KEY.length} chars»`));
  });

  it("goes as it came when there is nothing to hide: the same text, bytes, callback and answer", () => {
    const { got, target } = stream(), done = () => {}, bytes = Buffer.from([0xff, 0x00, 0xe2]);
    const lines = ["dmzbot server on http://127.0.0.1:8080\n", "\u001b[31mred\u001b[0m\tOlá 👋\r\n\n", "", "[turn] thread=t_1 tokens=1200 ms=35\n"];
    for (const line of lines) expect(target.write(line, "utf8", done)).toBe(false);
    target.write(bytes, done);
    target.write("c2stYW50", "base64");
    expect(got).toEqual([...lines.map((chunk) => ({ chunk, rest: ["utf8", done] })), { chunk: bytes, rest: [done] }, { chunk: "c2stYW50", rest: ["base64"] }]);
    expect(got[lines.length]!.chunk).toBe(bytes);
  });

  it("prints a notice in place of a line that could not be cleaned, never the line", () => {
    const { got, target } = stream();
    const replace = String.prototype.replace;
    try {
      String.prototype.replace = () => { throw new Error("broken"); };
      target.write(`key ${KEY}\n`);
    } finally { String.prototype.replace = replace; }
    expect(got.map((one) => one.chunk)).toEqual(["[log] a line was left out: it could not be cleaned of secrets\n"]);
  });

  it("says once what a secrets store prints while a line is being cleaned, after that line", () => {
    const { got, target } = stream();
    let asked = 0;
    const always = addHeldSecretScrubber((text) => { asked += 1; if (asked < 50) target.write(`store ${asked}: unreadable, key ${KEY}\n`); return text; });
    try { target.write("first\n"); target.write("second\n"); } finally { always(); }
    expect(got.map((one) => one.chunk)).toEqual(["first\n", `store 1: unreadable, key «redacted ${KEY.length} chars»\n`, "second\n", `store 3: unreadable, key «redacted ${KEY.length} chars»\n`]);
    expect(asked).toBe(4);
  });

  it("starts before anything else of the server is loaded", () => {
    expect(readFileSync(new URL("./index.ts", import.meta.url), "utf8")).toMatch(/^import "\.\/printed-output-on\.ts";/);
  });
});
