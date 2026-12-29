// What becomes of a message of a messenger that its conversation did not take: it comes again, or whoever wrote is told.
import { BOT_HELD_CODE, BOT_PAUSED_CODE } from "../../shared/bot-limit.ts";

export interface RefusalsDeps {
  /** The fixed notices of this conversation (messengers/notices.ts). */
  waits(conversation: string, botId: string): void;
  failed(conversation: string, botId: string): void;
  /** The files taken for these messages are nobody's. */
  drop(conversation: string, keys: readonly string[]): void;
}

const TRIES = 3;
const REMEMBERED = 1_000;
/** A pause and a restart end by themselves, however long they take. */
const PAUSED: ReadonlySet<unknown> = new Set([BOT_HELD_CODE, BOT_PAUSED_CODE]);

export function createRefusals(deps: RefusalsDeps) {
  const tries = new Map<string, number>(), told = new Set<string>();
  return {
    took(key: string): void { tries.delete(key); told.delete(key); },

    /** Returns when there is nothing left to try, and throws for the message to come again. */
    refused(error: unknown, key: string, { conversation, bot, messages }: { conversation: string; bot: string; messages: readonly { key: string }[] }): void {
      const { code: own, errorKey, body } = Object(error) as { code?: unknown; errorKey?: unknown; body?: { code?: unknown } }, code = body?.code ?? own;
      const drop = () => deps.drop(conversation, messages.map((message) => message.key));
      // The conversation has it already.
      if (errorKey === "serverError.send.idReused") return;
      if (errorKey === "serverError.send.cancelled") return drop();
      if (PAUSED.has(code)) {
        if (!told.has(key)) deps.waits(conversation, bot);
        told.add(key);
        if (told.size > REMEMBERED) told.delete(told.values().next().value!);
        throw error;
      }
      if (code === "restarting") throw error;
      const tried = (tries.get(key) ?? 0) + 1;
      if (code !== "spend_cap" && tried < TRIES) {
        tries.set(key, tried);
        throw error;
      }
      tries.delete(key);
      drop();
      deps.failed(conversation, bot);
    },
  };
}
