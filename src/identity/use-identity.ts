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

function ask(keepServer = false): Promise<IdentityState> {
  asked ??= identityGet<MeResponse>("/api/identity/me").then((result): IdentityState => {
    // A read that fails is not the local mode: a person already known stays as they were until a read answers.
    if (keepServer && known.status === "server" && !result.ok) return known;
    const state: IdentityState = result.ok && result.data?.person ? { status: "server", me: result.data } : { status: "local" };
    publish(state);
    return state;
  });
  return asked;
}

/** Reads /me again (the person's own change, a role change): the pages that show it follow. With `keepServer`, a read
 * that fails leaves the person as they were. */
export function reloadIdentity(options: { keepServer?: boolean } = {}): Promise<IdentityState> { asked = null; return ask(options.keepServer); }
/** What is known now, without asking: for code outside React. */
export const currentIdentity = (): IdentityState => known;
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
