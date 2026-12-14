// The test route that makes a turn's bearer may say who asked for that turn: only with the launcher's key, never in a release.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { testingKey, testingTurnOrigin } from "./testing-turn.ts";

const KEY = "synthetic-testing-key-0123456789abcdef";
const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", BETO = "p_bbbbbbbbbbbbbbbbbbbbbb";
const line = (id: string, sender: string, extra: object = {}) => ({ id, role: "user", kind: "text", text: id, sender: { id: sender }, ...extra });

describe("the key of the test routes", () => {
  it("is held only by a request that brings the launcher's own", () => {
    expect(testingKey(KEY, KEY)).not.toBeNull();
    for (const [expected, presented] of [[undefined, KEY], ["", ""], ["", KEY], [KEY, undefined], [KEY, ""], [KEY, `${KEY}x`], [KEY, KEY.replace("s", "z")], [KEY, [KEY, KEY]]] as const) {
      expect([expected, presented, testingKey(expected, presented as string | string[] | undefined)]).toEqual([expected, presented, null]);
    }
  });
});

describe("who asked for a turn the test route opens", () => {
  const key = testingKey(KEY, KEY);

  it("is the writer of the conversation's last line by a person", () => {
    expect(testingTurnOrigin(key, [line("1", BETO), line("2", ANA), { id: "3", role: "bot" }])).toEqual({ kind: "person", person: ANA });
  });

  it("is nobody when that line is no person's own, or there is none", () => {
    expect(testingTurnOrigin(key, [line("1", ANA), line("2", ANA, { relayed: true })])).toEqual({ kind: "none" });
    expect(testingTurnOrigin(key, [])).toEqual({ kind: "none" });
  });

  it("is never said without the key", () => {
    expect(testingTurnOrigin(null, [line("1", ANA)])).toBeNull();
    // A value that only looks like the key's holder is no key.
    expect(testingTurnOrigin({} as ReturnType<typeof testingKey>, [line("1", ANA)])).toBeNull();
  });

  it("is never said in a release, with the key or not", async () => {
    const bundled = await build({
      stdin: { contents: 'export { testingKey, testingTurnOrigin } from "./testing-turn.ts";', resolveDir: fileURLToPath(new URL(".", import.meta.url)), loader: "ts" },
      bundle: true, platform: "node", format: "esm", write: false, minifyWhitespace: true, minifySyntax: true, define: { __DMZ_RELEASE_BUILD__: "true" },
    });
    const released = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0]!.text).toString("base64")}`) as typeof import("./testing-turn.ts");
    expect(released.testingTurnOrigin(released.testingKey(KEY, KEY), [line("1", ANA)])).toBeNull();
  });

  it("is written down in one place of the server, the test route, after the key was checked", () => {
    const index = readFileSync(fileURLToPath(new URL("../index.ts", import.meta.url)), "utf8");
    expect(index.split("turnActors.registerTurnActor(").length - 1).toBe(1);
    expect(index.split("testingTurnOrigin(").length - 1).toBe(1);
    const route = index.indexOf('path === "/api/testing/internal-capability"'), refused = index.indexOf('return json(res, 404, { error: "not found" });', route);
    const checked = index.indexOf("testingKey(process.env.DMZ_TEST_INTERNAL_CAPABILITY_KEY", route), written = index.indexOf("turnActors.registerTurnActor(");
    expect(route).toBeGreaterThan(0);
    expect([checked > route, refused > checked, written > refused, written < index.indexOf('if (path.startsWith("/api/internal/"))', route)]).toEqual([true, true, true, true]);
  });
});
