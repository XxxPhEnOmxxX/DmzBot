// A send from a connected mailbox is a send on the person's behalf (2026-12-24-29): it follows the bot's "Send on your
// behalf" rule through the same hold as the connected apps (outbound-hold.ts). The card shows the whole message; the
// decision log and the notification get only how many it goes to.
import type { GateVerdict } from "../mandate-gate.ts";
import type { OutboundHold, OutboundHoldBot } from "../outbound-hold.ts";
import { EmailError, type SendInput } from "./client.ts";
import { EMAIL_SEND_TOOL } from "./send-tool.ts";

export interface EmailSendRequest { botId: string; threadId: string; from: string; input: SendInput }

/** Answers once the send may go. `dispatch` is called right before it goes out and throws if it no longer may. */
export type EmailSendHold = ((send: EmailSendRequest, assertActive: () => void, gone?: AbortSignal) => Promise<{ ok: true; dispatch(): void } | { ok: false; text: string }>) & {
  /** Any other change to the mailbox (a draft, a move): free unless the conversation holds lasting changes. */
  change(asked: { botId: string; threadId: string; tool: string; detail: string; brief: string; args?: Record<string, unknown> }, assertActive: () => void, gone?: AbortSignal): Promise<{ ok: true } | { ok: false; text: string }>;
};

export interface EmailSendHoldDeps {
  hold(): OutboundHold;
  bot(id: string): OutboundHoldBot | undefined | null;
  /** Whether the conversation's turn runs at Full access. */
  fullAccess(botId: string, threadId: string): boolean;
  /** The conversation holds lasting changes (risk-gate.ts). */
  holds(botId: string, threadId: string): boolean;
  /** The door of a turn nobody watches (mandate-gate.ts): it decides there, and no card follows. */
  mandate?(botId: string, threadId: string, tool: string, args: Record<string, unknown>, again?: boolean): GateVerdict;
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
  const send = async ({ botId, threadId, from, input }: EmailSendRequest, assertActive: () => void, gone?: AbortSignal): ReturnType<EmailSendHold> => {
    const bot = deps.bot(botId);
    if (!bot) return { ok: false, text: "DmzBot did not send this: this bot no longer exists." };
    // The whole message, so a yes to one is not a yes to another.
    const mandated = (again = false) => deps.mandate?.(botId, threadId, EMAIL_SEND_TOOL, { from, ...input }, again) ?? null;
    const first = mandated();
    if (first) {
      // Asked again right before it goes: what was taken away meanwhile still wins.
      return first.ok ? { ok: true, dispatch() { const again = mandated(true); if (again && !again.ok) throw new EmailError("refused", again.text); } } : first;
    }
    const recipients = input.to.length + (input.cc?.length ?? 0) + (input.bcc?.length ?? 0);
    const fullAccess = deps.fullAccess(botId, threadId);
    const held = deps.holds(botId, threadId) ? "send" as const : undefined;
    const send = { threadId, tool: EMAIL_SEND_TOOL, opaque: false, held };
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
        try { deps.hold().beforeDispatch({ ...send, held: deps.holds(botId, threadId) ? "send" : undefined, bot: fresh, fullAccess: fullAccess && deps.fullAccess(botId, threadId), approved: answer.approved, gone }); }
        catch (error) { throw new EmailError("refused", (error as Error).message); }
      },
    };
  };
  return Object.assign(send, {
    async change({ botId, threadId, tool, detail, brief, args }: Parameters<EmailSendHold["change"]>[0], assertActive: () => void, gone?: AbortSignal) {
      const mandated = deps.mandate?.(botId, threadId, tool, args ?? {});
      if (mandated) return mandated;
      if (!deps.holds(botId, threadId)) return { ok: true as const };
      const bot = deps.bot(botId);
      if (!bot) return { ok: false as const, text: "DmzBot did not do this: this bot no longer exists." };
      const answer = await deps.hold().hold({
        bot, threadId, tool, opaque: false, fullAccess: false, gone, held: "change", calls: [{ slug: tool, shown: { detail, brief } }],
        active: () => { try { assertActive(); return true; } catch { return false; } },
      });
      return answer.ok ? { ok: true as const } : answer;
    },
  });
}
