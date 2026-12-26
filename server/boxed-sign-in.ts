// Which of an engine's sign-ins this server still takes while its bots run in the sandbox (change 2026-12-14-27): only one
// the server itself keeps and renews. A sign-in only the engine's program renews would leave a login file the sandbox
// cannot protect, so its route answers as one that is off.
import { botBox } from "./bot-box/box.ts";

/** The ChatGPT plan: the server does the sign-in and renews its tokens (chatgpt-plan-auth.ts). */
const serverKeeps = (instance: { driver?: string; config?: unknown } | undefined): boolean =>
  instance?.driver === "codex" && (instance.config as { authMode?: unknown } | null | undefined)?.authMode === "chatgpt-plan";

export function signInIsOff(instance: { driver?: string; config?: unknown } | undefined, boxed: () => boolean = () => botBox.enabled() || botBox.refusing()): boolean {
  return boxed() && !serverKeeps(instance);
}
