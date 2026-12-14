import { shownPersonName } from "../../shared/bot-owner.ts";

/** The name an identity.db person's session shows in the Activity: the directory's, else the session's own name. An address is never the label. */
export function identityActorLabel(session: { label: string; email?: string }, directoryName: () => string | null): string {
  const label = session.label.trim();
  return directoryName() ?? shownPersonName(label && label !== session.email ? label : session.email ?? label);
}
