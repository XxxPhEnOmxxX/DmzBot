// Whether this server is in server mode, and who is signed in: asked once from GET /api/identity/me, which only the server
// mode answers. The local mode never does, so every page there stays as it was.
import { useEffect, useState } from "react";

import type { MeResponse } from "../../shared/identity/types";
import { identityGet } from "./identity-api";

export type IdentityState = { status: "loading" } | { status: "local" } | { status: "server"; me: MeResponse };

let asked: Promise<IdentityState> | null = null;
const listeners = new Set<(state: IdentityState) => void>();
let known: IdentityState = { status: "loading" };

const publish = (state: IdentityState) => { known = state; listeners.forEach((listener) => listener(state)); };

function ask(): Promise<IdentityState> {
  asked ??= identityGet<MeResponse>("/api/identity/me").then((result): IdentityState => {
    const state: IdentityState = result.ok && result.data?.person ? { status: "server", me: result.data } : { status: "local" };
    publish(state);
    return state;
  });
  return asked;
}

/** Reads /me again (the person's own change, a role change): the pages that show it follow. */
export function reloadIdentity(): Promise<IdentityState> { asked = null; return ask(); }
/** For tests: forget what was learned. */
export function forgetIdentity(): void { asked = null; known = { status: "loading" }; }

export function useIdentity(): IdentityState {
  const [state, setState] = useState<IdentityState>(known);
  useEffect(() => {
    listeners.add(setState);
    if (known.status === "loading") void ask(); else setState(known);
    return () => { listeners.delete(setState); };
  }, []);
  return state;
}
