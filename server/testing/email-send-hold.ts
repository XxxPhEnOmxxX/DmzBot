import type { EmailSendHold } from "../email/send-hold.ts";

/** For a test of the Email host that is not about approval: every send goes. */
export const openSendHold: EmailSendHold = async () => ({ ok: true, dispatch() {} });
