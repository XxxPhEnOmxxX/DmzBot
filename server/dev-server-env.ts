import { devServerModeDataDir } from "./data-dir.ts";

/** What `pnpm dev:server` sets before it loads the server: always a company's server, at an address nothing resolves,
 * with no mail leaving, so `pnpm dev:seed` can sign the owner and one person in. `--server-mode` is accepted and
 * ignored: there is no other mode. It only runs on a DMZ_DATA_DIR of its own, since the folder is converted for good. */
export function prepareDevServerEnvironment(env: NodeJS.ProcessEnv, _argv: readonly string[] = []): void {
  devServerModeDataDir(env, "pnpm dev:server");
  env.DMZ_PUBLIC_URL = "https://dmz.example.test";
  env.DMZ_SIGNIN_SMTP_URL ??= "smtp://127.0.0.1:9";
  env.DMZ_SIGNIN_SMTP_FROM ??= "DmzBot <noreply@acme.test>";
  // A developer's machine runs its own bots; DMZ_BOT_BOX=1 tries the sandbox here.
  env.DMZ_BOT_BOX ??= "0";
}
