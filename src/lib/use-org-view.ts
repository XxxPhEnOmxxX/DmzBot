// The groups for a screen that only shows them: read once the person is known to be signed in, and again when they change.
// A failed read keeps what was shown; with nothing read, the screen is as one with no groups.
import { useCallback, useEffect, useState } from "react";

import { useIdentity } from "@/identity/use-identity";
import { loadOrg } from "@/lib/org-api";
import { useOrgChanges } from "@/lib/org-events";
import type { OrgView } from "../../shared/org";

export function useOrgView(wanted = true): OrgView | null {
  const signedIn = useIdentity().status === "server";
  const [view, setView] = useState<OrgView | null>(null);
  const load = useCallback(async () => {
    if (!signedIn || !wanted) return;
    const result = await loadOrg();
    if (result.ok && Array.isArray(result.data?.units)) setView(result.data);
  }, [signedIn, wanted]);
  useEffect(() => { void load(); }, [load]);
  useOrgChanges(() => void load());
  return wanted ? view : null;
}
