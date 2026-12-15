// `pnpm dev:server`: the harness from a source checkout, whose UI reaches it through Vite's dev proxy in a browser on
// this machine. DMZ_DEV_TRUST_LOCAL_BROWSER=0 tries the sign-in a self-hosted server asks a browser for.
// `pnpm dev:server --server-mode` runs it as a company's server instead, at an address nothing resolves, with no mail
// leaving: `pnpm dev:seed` then signs the owner and one person in, and Vite's proxy (scripts/dev-proxy.ts) goes as them.
// It only runs on a DMZ_DATA_DIR of its own: server mode converts the folder, and ~/.dmzbot would not go back.
import { devServerModeDataDir } from "./data-dir.ts";

if (process.argv.includes("--server-mode")) {
  try {
    devServerModeDataDir(process.env, "pnpm dev:server --server-mode");
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
  delete process.env.DMZ_DEV_TRUST_LOCAL_BROWSER;
  process.env.DMZ_MODE = "server";
  process.env.DMZ_PUBLIC_URL = "https://dmz.example.test";
  process.env.DMZ_SIGNIN_SMTP_URL ??= "smtp://127.0.0.1:9";
  process.env.DMZ_SIGNIN_SMTP_FROM ??= "DmzBot <noreply@acme.test>";
} else {
  process.env.DMZ_DEV_TRUST_LOCAL_BROWSER ??= "1";
}
await import("./index.ts");
