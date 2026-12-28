import { useCallback } from "react";
import type { ComponentProps } from "react";
import type { StudioItem } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { blockOf } from "@/lib/studio/change-api";
import { useStudioChanges } from "../use-studio-changes";
import { FieldNotice } from "./FieldNotice";
import { InlinePreview } from "./InlinePreview";
import type { ItemRow } from "./ItemRow";
import { itemName } from "./item-words";

/** The switches of the items of one node: the props of each ItemRow. Leaving out holds at once, with an undo; taking back
 * shows first what the server says it does. `hold` keeps the reading still meanwhile. */
export function useItemChanges({ hold, nameOf = itemName }: { hold: () => () => void; /** What the row calls it, for everything said of it to agree. */ nameOf?: (item: StudioItem) => string }): (item: StudioItem) => Pick<ComponentProps<typeof ItemRow>, "onBlock" | "busy" | "below"> {
  const { asking, notice, change, apply, cancel, undo, dismiss } = useStudioChanges({ hold });
  return useCallback((item) => {
    const name = nameOf(item), asked = asking?.node === item.id ? asking : null, said = notice?.node === item.id ? notice : null;
    return {
      busy: asked?.sending || said?.sending || false,
      onBlock: (blocked) => { const operation = blockOf(item, blocked); if (operation) change(operation, { node: item.id, text: t("studio.item.blocked", { name }) }); },
      below: asked ? <InlinePreview title={asked.gives ? t("studio.item.giveBack", { name }) : t("studio.item.takeAway", { name })} preview={asked.preview} error={asked.error} sending={asked.sending} onApply={apply} onCancel={cancel} />
        : said && <FieldNotice key={said.key} text={said.text} failed={said.failed || said.stays} sending={said.sending} onUndo={said.change === undefined ? undefined : undo} onDone={dismiss} />,
    };
  }, [asking, notice, nameOf, change, apply, cancel, undo, dismiss]);
}
