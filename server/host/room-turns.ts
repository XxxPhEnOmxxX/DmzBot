// The record of each room member turn: it acts for the person's line that started its run, for that turn generation alone,
// while the run lasts (server/host/acting-person.ts reads whom it acts for).
import type { RoomRun } from "./acting-person.ts";

export function createRoomTurns() {
  /** Each room member turn's generation, while its run lasts: the harness's own record of which line started it. */
  const roomTurnOperations = new Map<string, RoomRun>();
  return {
    /** A room member turn of this run started: its generation acts for the line the run answers. */
    roomTurnStarted(generation: string, run: RoomRun): void { roomTurnOperations.set(generation, run); },
    /** The run ended: none of its turn generations act for anyone any more. */
    roomTurnEnded(run: RoomRun): void { for (const [generation, owner] of roomTurnOperations) if (owner === run) roomTurnOperations.delete(generation); },
    /** The run a room member turn generation belongs to, while it lasts. */
    roomRun: (generation: string): RoomRun | undefined => roomTurnOperations.get(generation),
  };
}
