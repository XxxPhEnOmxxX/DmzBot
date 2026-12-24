// A send from a connected mailbox is a send on the person's behalf (2026-12-24-29): it follows the bot's "Send on your
// behalf" rule through the same hold as the connected apps (outbound-hold.ts). The card shows the whole message; the
// decision log and the notification get only how many it goes to.
import type { OutboundHold, OutboundHoldBot } from "../outbound-hold.ts";
import { EmailError, type SendInput } from "./client.ts";
import { EMAIL_SEND_TOOL } from "./send-tool.ts";

export interface EmailSendRequest { botId: string; threadId: string; from: string; input: SendInput }

/** Answers once the send may go. `dispatch` is called right before it goes out and throws if it no longer may. */
export type EmailSendHold = (send: EmailSendRequest, assertActive: () => void, gone?: AbortSignal) => Promise<{ ok: true; dispatch(): void } | { ok: false; text: string }>;

export interface EmailSendHoldDeps {
  hold(): OutboundHold;
  bot(id: string): OutboundHoldBot | undefined | null;
  /** Whether the conversation's turn runs at Full access. */
  fullAccess(botId: string, threadId: string): boolean;
}

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function cardText(from: string, input: SendInput): string {
  const list = (label: string, values: readonly string[] | undefined) => (values?.length ? [`${label}: ${values.join(", ")}`] : []);
  return [
    `From: ${from}`,
    ...list("To", input.to),
    ...list("Cc", input.cc),
    ...list("Bcc", input.bcc),
    `Subject: ${input.subject}`,
    ...(input.inReplyTo ? [`In reply to: ${input.inReplyTo}`] : []),
    ...list("Attachments", input.files?.map((file) => `${file.filename} (${size(file.content.length)})`)),
    ...list("Images in the message", input.inline_images?.map((image) => `${image.cid} (${size(Buffer.from(image.data_base64, "base64").length)})`)),
    "",
    input.text,
    ...(input.html ? ["", "HTML version, which most mail apps show instead:", input.html] : []),
  ].join("\n");
}

export function createEmailSendHold(deps: EmailSendHoldDeps): EmailSendHold {
  return async ({ botId, threadId, from, input }, assertActive, gone) => {
    const bot = deps.bot(botId);
    if (!bot) return { ok: false, text: "DmzBot did not send this: this bot no longer exists." };
    const recipients = input.to.length + (input.cc?.length ?? 0) + (input.bcc?.length ?? 0);
    const fullAccess = deps.fullAccess(botId, threadId);
    const send = { threadId, tool: EMAIL_SEND_TOOL, opaque: false };
    const answer = await deps.hold().hold({
      ...send, bot, fullAccess, gone,
      calls: [{ slug: EMAIL_SEND_TOOL, shown: { detail: cardText(from, input), brief: `${recipients} recipient${recipients === 1 ? "" : "s"}` } }],
      active: () => { try { assertActive(); return true; } catch { return false; } },
    });
    if (!answer.ok) return answer;
    return {
      ok: true,
      dispatch() {
        const fresh = deps.bot(botId);
        if (!fresh) throw new EmailError("refused", "DmzBot did not send this: this bot no longer exists.");
        try { deps.hold().beforeDispatch({ ...send, bot: fresh, fullAccess: fullAccess && deps.fullAccess(botId, threadId), approved: answer.approved, gone }); }
        catch (error) { throw new EmailError("refused", (error as Error).message); }
      },
    };
  };
}
