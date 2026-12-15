// A request a turn moves with select_computer is continued on its new place once the turn ends (server/index.ts).
import type { Surface } from "../surface.ts";

/** A request a turn is moving with select_computer, continued on its new place once the turn ends (server/index.ts). */
export interface ComputerSelection<Opts, Outcome, Source, Data> {
  generation: string;
  botId: string;
  /** None for a teammate's hand-off, which moves only to the browser and continues with `handoff.opts`. */
  source?: Source;
  text: string;
  dataContext?: Data;
  handoff?: { opts: Opts; outcome?: Outcome };
  mounted?: Surface;
  selected?: Surface;
  previousSurface?: Surface;
}
