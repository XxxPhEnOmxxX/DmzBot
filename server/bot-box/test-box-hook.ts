// A fake box and a fake broker, so the isolated fixture and the server-mode e2e start the real server on a machine
// without the box (spec 2026-12-13-autoridade-dos-agentes, "Gancho de build de teste"; docs/changes/decisions.md,
// gancho-de-teste-da-05). SECURITY: it takes both a build without the release mark and the key in DMZ_TEST_BOT_BOX_KEY.
// The server bundle (scripts/bundle-server.mjs) defines the mark, so in every release built from it the hook's code is
// gone and the key is never read. A server run from source (`pnpm dmz serve`) has no mark: only the key, which only
// test launchers set, keeps the hook off there.
import type { BoxDetection } from "./detect.ts";

declare const __DMZ_RELEASE_BUILD__: boolean | undefined;

/** What scripts/bundle-server.mjs hands esbuild for the server's build. */
export const RELEASE_BUILD_DEFINE: Readonly<Record<string, string>> = { __DMZ_RELEASE_BUILD__: "true" };

export const TEST_BOX_HOOK_ENV = "DMZ_TEST_BOT_BOX_KEY";

export interface FakeBox {
  platform: NodeJS.Platform;
  detect(): BoxDetection;
  selfTest(): Promise<boolean>;
}

export interface FakeBroker {
  open(): Promise<{ close(): Promise<void> }>;
}

export function isTestBuild(): boolean {
  return !(typeof __DMZ_RELEASE_BUILD__ !== "undefined" && __DMZ_RELEASE_BUILD__);
}

/** The fakes, which meet the four start conditions of server-mode-box.ts; null in a release build (whose environment it
 * does not read) and without a well-formed key. When it gives them, it says so in the log. Everything it reads is written
 * inside it: esbuild keeps a module-level value that only the release build's dead branch used. */
export function testBoxHook(env: NodeJS.ProcessEnv, build: { test: boolean }, log: (line: string) => void = console.error): { box: FakeBox; broker: FakeBroker } | null {
  if (typeof __DMZ_RELEASE_BUILD__ !== "undefined" && __DMZ_RELEASE_BUILD__) return null;
  if (!build.test) return null;
  // At least 32 characters of base64url or hex: a key a launcher generated, never a flag someone typed.
  if (!/^[A-Za-z0-9_-]{32,}$/.test(env.DMZ_TEST_BOT_BOX_KEY ?? "")) return null;
  log("bot box: TEST BUILD HOOK ACTIVE - the bot box and the credential broker are FAKE: bots run outside any box. This server is for tests only.");
  return {
    box: {
      platform: "linux",
      detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: "fake-bwrap", socat: null } }),
      selfTest: async () => true,
    },
    broker: { open: async () => ({ close: async () => {} }) },
  };
}
