import { useEffect } from "react";

import type { Action } from "@/state/store";
import { takeConnectRequest } from "./connect-link";
import { replaceUrl } from "./replace-url";

/** Opens the page a `/?connect=` link asks for, once, and leaves the address clean. */
export function useConnectLink(dispatch: (action: Action) => void): void {
  useEffect(() => {
    const request = takeConnectRequest(window.location.href);
    if (!request) return;
    replaceUrl(request.rest);
    dispatch("section" in request ? { type: "toggleAppSettings", open: true, section: request.section } : { type: "togglePlugins", open: true, surface: request.surface });
  }, [dispatch]);
}
