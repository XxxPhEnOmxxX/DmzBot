import { afterAll } from "vitest";

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { Plugin } from "esbuild";

import { usePlainFetchInTests } from "../safe-fetch.ts";
// What a test's child process needs to reach the test's fake servers on loopback (server/testing/loopback-fakes-fetch-hook.mjs).
const HOOK = new URL("./loopback-fakes-fetch-hook.mjs", import.meta.url).href;

export const loopbackFakes = (...urls: readonly string[]): { flags: string[]; env: Record<string, string> } => ({
  flags: ["--import", HOOK],
  env: { DMZ_TEST_FAKE_PORTS: urls.map((url) => new URL(url).port).join(",") },
});

/** For a test file whose fakes listen on loopback: its own process's fetch, and every child process it starts, reach them.
 * Only for tests, and only for fakes: nothing here is a way for the server to reach loopback. */
export function allowLoopbackFakes(): void {
  usePlainFetchInTests();
  const before = { options: process.env.NODE_OPTIONS, ports: process.env.DMZ_TEST_FAKE_PORTS };
  process.env.NODE_OPTIONS = [before.options, "--import", HOOK].filter(Boolean).join(" ");
  process.env.DMZ_TEST_FAKE_PORTS = "*";
  afterAll(() => {
    if (before.options === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = before.options;
    if (before.ports === undefined) delete process.env.DMZ_TEST_FAKE_PORTS; else process.env.DMZ_TEST_FAKE_PORTS = before.ports;
  });
}

/** For a test that bundles the proxy with esbuild and runs the bundle against its fakes: the bundle's own copy of
 * serverFetch is the plain fetch, which only this test's build has. */
export const plainFetchBundle: Plugin = {
  name: "plain-fetch-for-a-test-bundle",
  setup(build) {
    const file = fileURLToPath(new URL("../safe-fetch.ts", import.meta.url));
    build.onLoad({ filter: /safe-fetch\.ts$/ }, (args) => {
      if (args.path !== file) return undefined;
      const source = readFileSync(file, "utf8"), line = "return plainFetch ? globalThis.fetch : (safeFetch as typeof fetch);";
      if (!source.includes(line)) throw new Error("serverFetch no longer reads like the plain-fetch plugin expects");
      return { contents: source.replace(line, "return globalThis.fetch;"), loader: "ts" };
    });
  },
};
