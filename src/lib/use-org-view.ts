// The groups for a screen that only shows them: read once the person is known to be signed in, and again when they change.
// A failed read keeps what was shown; with nothing read, the screen is as one with no groups.
import { useCallback, useEffect, useState } from "react";

import { useIdentity } from "@/identity/use-identity";
import { loadOrg } from "@/lib/org-api";
import { useOrgChanges } from "@/lib/org-events";
import type { OrgView } from "../../shared/org";

export function useOrgView(wanted = true): OrgView | null {
  return useOrgRead(wanted).view;
}

/** The same, for a screen that has nothing else to show: whether the read failed, and reading again. */
export function useOrgRead(wanted = true): { view: OrgView | null; failed: boolean; again: () => void } {
  const signedIn = useIdentity().status === "server";
  const [view, setView] = useState<OrgView | null>(null), [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    if (!signedIn || !wanted) return;
    const result = await loadOrg();
    const read = result.ok && Array.isArray(result.data?.units);
    if (result.ok && read) setView(result.data);
    setFailed(!read);
  }, [signedIn, wanted]);
  useEffect(() => { void load(); }, [load]);
  useOrgChanges(() => void load());
  return { view: wanted ? view : null, failed, again: () => { setFailed(false); void load(); } };
}
