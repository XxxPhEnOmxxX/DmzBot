// A main port the server cannot take has to end the process, or its launcher and the container's restart policy never
// know. When start-up waits for nothing it reaches the listen inside a V8 platform task, where Node 24 loses what an
// `error` event with no listener throws: no uncaughtException, a server that stays up and says nothing (2026-12-17-23).
import type { EventEmitter } from "node:events";

/** Until `server` listens, throws its error in a later turn of the event loop, where the crash guard takes it: it logs
 * the port, stops the engines, releases the data folder and exits with CRASH_EXIT_CODE. */
export function raiseListenFailure(server: EventEmitter, later: (work: () => void) => void = setImmediate): void {
  const raise = (error: Error) => later(() => { throw error; });
  server.once("error", raise);
  server.once("listening", () => server.off("error", raise));
}
