import type { ReactNode } from "react";
import { t } from "@/lib/i18n";
import type { ChannelOperation } from "@/lib/studio/change-api";
import { useNodeChanges } from "../open/use-node-changes";

/** The changes made to channels from one place. `change` takes the key of what was touched, and `under` draws there what
 * the server asks a yes for, or what it did. `changed` is called after each change. */
export function useChannelChanges({ hold, changed }: { hold: () => () => void; changed: () => void }): { change: (at: string, operation: ChannelOperation) => void; under: (at: string, title: string, yes?: { applyLabel: string; danger: boolean; finalSaid?: boolean }) => ReactNode; busy: boolean } {
  return useNodeChanges<ChannelOperation>({ hold, changed, saved: t("studio.channels.saved") });
}
