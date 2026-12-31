// The turn of the internal call being answered, for what is made far from its route and has to know which turn made it: a
// conversation may have several running at once. A leaf module.
import { AsyncLocalStorage } from "node:async_hooks";

export interface CallTurn { threadId: string; generation: string }

const calls = new AsyncLocalStorage<CallTurn>();

/** For the rest of this request, from the gate every internal call passes (host/internal-turn-gate.ts). */
export const enterCallTurn = (turn: CallTurn): void => calls.enterWith(turn);
export const inCallTurn = <T>(turn: CallTurn, work: () => T): T => calls.run(turn, work);
export const callTurn = (): CallTurn | undefined => calls.getStore();
