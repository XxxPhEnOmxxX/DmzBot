// What a Claude process that ended before its result is told as.
import type { ServerText } from "../../shared/server-text.ts";
import { noticeFailure } from "../chat-notices.ts";

/** Claude Code 2.1.358 exits with this when full access is asked for under uid 0. The CLI's own refusal is read, not
 * guessed before the launch: it alone knows the uid it runs as and the sandboxes it accepts. */
const ROOT_REFUSAL = /cannot be used with root\/sudo privileges/;

export function claudeExitFailure(exit: number | string | null, stderr: string): { message: string; text?: ServerText } {
  if (ROOT_REFUSAL.test(stderr)) return noticeFailure("chat.notice.claudeRootFullAccess");
  return { message: `claude exited ${exit} before result${stderr ? `: ${stderr.trim().slice(-300)}` : ""}` };
}
