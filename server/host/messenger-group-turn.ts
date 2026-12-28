// What the engine is given for a turn of a messenger's group, whoever asked for it (spec 2026-12-27-96, section 5).
import type { SendTurnInput } from "../contracts.ts";

/** Security invariant: anyone in the group writes to the model, so the engine has nothing of its own there: no command, no
 * file, no search, no picture and no helper. What is left calls the server, which answers by group
 * (messenger-group-reach.ts). Only for an engine that confines a turn (`guestTurns`); each one's own test proves it. */
export const GROUP_TURN = {
  approvalMode: "ask", guestConfined: true, noEngineImages: true, builtInsOff: ["files", "web", "subagents"],
} as const satisfies Partial<SendTurnInput>;
