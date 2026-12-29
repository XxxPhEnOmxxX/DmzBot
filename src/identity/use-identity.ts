// Who is signed in, asked from GET /api/identity/me. A read that fails names nobody and forgets nobody: it is asked again,
// waiting longer each time, while something on the page follows the answer.
import { useEffect, useState } from "react";

import type { MeResponse } from "../../shared/identity/types";
import { forgetRefusals } from "@/lib/admin-scope";
import { followAccountLanguage } from "@/lib/language-preference";
import { noteRefusedRequest } from "@/lib/session-ended";
import { identityGet } from "./identity-api";

/** `loading`: nobody known yet; `failed` once a read has come back without saying who. */
export type IdentityState = { status: "loading"; failed?: true } | { status: "server"; me: MeResponse };

const RETRY_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];

let asked: Promise<IdentityState> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
const listeners = new Set<(state: IdentityState) => void>();
let known: IdentityState = { status: "loading" };

const publish = (state: IdentityState) => { known = state; listeners.forEach((listener) => listener(state)); };

function stopRetrying(): void {
  if (retry) clearTimeout(retry);
  retry = null;
}

function ask(): Promise<IdentityState> {
  asked ??= identityGet<MeResponse>("/api/identity/me").then((result): IdentityState => {
    if (result.ok && result.data?.person) {
      failures = 0;
      stopRetrying();
      if (result.data.language !== undefined) followAccountLanguage(result.data.language);
      forgetRefusals();
      publish({ status: "server", me: result.data });
      return known;
    }
    if (!result.ok && result.refusal.status === 401) noteRefusedRequest();
    asked = null;
    if (known.status === "loading" && !known.failed) publish({ status: "loading", failed: true });
    if (!retry && listeners.size) {
      retry = setTimeout(() => { retry = null; void ask(); }, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
    }
    return known;
  });
  return asked;
}

/** Reads /me again (the person's own change, a role change): the pages that show it follow. */
export function reloadIdentity(): Promise<IdentityState> { stopRetrying(); asked = null; return ask(); }
/** What is known now, without asking: for code outside React. */
export const currentIdentity = (): IdentityState => known;
/** For tests: forget what was learned. */
export function forgetIdentity(): void { stopRetrying(); failures = 0; asked = null; known = { status: "loading" }; }

export function useIdentity(): IdentityState {
  const [state, setState] = useState<IdentityState>(known);
  useEffect(() => {
    listeners.add(setState);
    setState(known);
    if (known.status === "loading" && !retry) void ask();
    return () => {
      listeners.delete(setState);
      if (!listeners.size) stopRetrying();
    };
  }, []);
  return state;
}
