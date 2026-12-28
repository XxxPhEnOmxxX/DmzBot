// DMZ_UI_REQUIRED=1: this run must drive the screens in a real browser. Without one a screen test skips and the run still
// passes, so a red screen goes unseen. The two paths are given, never looked for, so nothing is downloaded either.
import { statSync } from "node:fs";

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

/** Throws, before any test, when a browser this run must have is missing; otherwise turns every screen test on. */
export function requireUiBrowser(env: NodeJS.ProcessEnv = process.env, root = process.getuid?.() === 0): void {
  if (env.DMZ_UI_REQUIRED !== "1") return;
  const missing: string[] = [];
  for (const name of ["DMZ_AGENT_BROWSER_PATH", "AGENT_BROWSER_EXECUTABLE_PATH"]) {
    const path = env[name]?.trim();
    if (!path) missing.push(`${name} is not set`);
    else if (!isFile(path)) missing.push(`${name} leads nowhere: ${path}`);
  }
  if (root && env.DMZ_BROWSER_SANDBOX !== "0") missing.push("as root, Chrome starts only with DMZ_BROWSER_SANDBOX=0");
  if (missing.length) throw new Error(`DMZ_UI_REQUIRED=1, but no browser can run here: ${missing.join("; ")}`);
  env.DMZ_UI_E2E = "1";
}
