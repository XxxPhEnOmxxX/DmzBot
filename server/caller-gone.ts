// Who asked for a send may stop waiting while the person's card is still up: the bridge's connection drops, or its
// turn ends. An Allow after that must send nothing, or the model, already told it failed, would send it again.
import type { ServerResponse } from "node:http";

/** Aborts once the request's connection closes with no answer written. */
export function callerGone(res: ServerResponse): AbortSignal {
  const gone = new AbortController();
  const check = () => { if (!res.writableEnded) gone.abort(); };
  if (res.destroyed) check();
  else res.once("close", check);
  return gone.signal;
}
