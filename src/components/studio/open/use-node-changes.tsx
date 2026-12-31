import { useEffect, useRef, type ReactNode } from "react";
import type { ChannelOperation, ItemOperation, WorkOperation } from "@/lib/studio/change-api";
import { useStudioChanges } from "../use-studio-changes";
import { FieldNotice } from "./FieldNotice";
import { InlinePreview } from "./InlinePreview";

/** The changes made from one place of an open node. `change` takes the key of what was touched, and `under` draws there
 * what the server asks a yes for, or what it did. `changed` is called after each change. */
export function useNodeChanges<Operation extends ItemOperation | ChannelOperation | WorkOperation>({ hold, changed, saved }: { hold: () => () => void; changed: () => void; /** What is said when a change holds at once. */ saved: string }): { change: (at: string, operation: Operation) => void; under: (at: string, title: string, yes?: { applyLabel: string; danger: boolean; finalSaid?: boolean }) => ReactNode; busy: boolean } {
  const { asking, notice, change, apply, cancel, undo, dismiss } = useStudioChanges({ hold });
  const latest = useRef(changed), done = notice && !notice.failed && !notice.sending ? notice.key : 0;
  latest.current = changed;
  useEffect(() => { if (done) latest.current(); }, [done]);
  return {
    busy: Boolean(asking?.sending || notice?.sending),
    change: (at, operation) => change(operation, { node: at, text: saved }),
    under: (at, title, yes) => {
      if (asking?.node === at) return <InlinePreview title={title} {...yes} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={apply} onCancel={cancel} />;
      return notice?.node === at ? <FieldNotice key={notice.key} text={notice.text} failed={notice.failed || notice.stays} sending={notice.sending} onUndo={notice.change === undefined ? undefined : undo} onDone={dismiss} /> : null;
    },
  };
}
