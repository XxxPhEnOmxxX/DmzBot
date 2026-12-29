import { useEffect, useRef, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import type { ChannelOperation } from "@/lib/studio/change-api";
import { FieldNotice } from "../open/FieldNotice";
import { InlinePreview } from "../open/InlinePreview";
import { useStudioChanges } from "../use-studio-changes";

/** The changes made to channels from one place. `change` takes the key of what was touched, and `under` draws there what
 * the server asks a yes for, or what it did. `changed` is called after each change. */
export function useChannelChanges({ hold, changed }: { hold: () => () => void; changed: () => void }): { change: (at: string, operation: ChannelOperation) => void; under: (at: string, title: string) => ReactNode; busy: boolean } {
  const { asking, notice, change, apply, cancel, undo, dismiss } = useStudioChanges({ hold });
  const latest = useRef(changed), done = notice && !notice.failed && !notice.sending ? notice.key : 0;
  latest.current = changed;
  useEffect(() => { if (done) latest.current(); }, [done]);
  return {
    busy: Boolean(asking?.sending || notice?.sending),
    change: (at, operation) => change(operation, { node: at, text: t("studio.channels.saved") }),
    under: (at, title) => {
      if (asking?.node === at) return <InlinePreview title={title} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={apply} onCancel={cancel} />;
      return notice?.node === at ? <FieldNotice key={notice.key} text={notice.text} failed={notice.failed || notice.stays} sending={notice.sending} onUndo={notice.change === undefined ? undefined : undo} onDone={dismiss} /> : null;
    },
  };
}
