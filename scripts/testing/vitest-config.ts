import type { ConfigEnv } from "vite";
import viteConfig from "../../vite.config.ts";

const VITEST_ENV: ConfigEnv = { command: "serve", mode: "test", isSsrBuild: false, isPreview: false };

/** The `test` block of vite.config.ts as vitest resolves it: the config is a function of the Vite command. */
export async function vitestConfig() {
  return (await viteConfig(VITEST_ENV)).test ?? {};
}
