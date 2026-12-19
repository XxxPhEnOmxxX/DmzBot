// What a test's child process needs to reach the test's fake servers on loopback (server/testing/loopback-fakes-fetch-hook.mjs).
const HOOK = new URL("./loopback-fakes-fetch-hook.mjs", import.meta.url).href;

export const loopbackFakes = (...urls: readonly string[]): { flags: string[]; env: Record<string, string> } => ({
  flags: ["--import", HOOK],
  env: { DMZ_TEST_FAKE_PORTS: urls.map((url) => new URL(url).port).join(",") },
});
