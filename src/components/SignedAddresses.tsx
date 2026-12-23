import { useState } from "react";
import { t } from "@/lib/i18n";
import { maskAddressSignatures } from "../../shared/redact";

/** Security: whoever has a signed address whole can open it, so a tool's details mask its signature until asked, and again once closed. */
export function useSignedAddresses(texts: readonly (string | undefined)[]) {
  const [whole, setWhole] = useState(false);
  const signed = texts.some((text) => text !== undefined && maskAddressSignatures(text) !== text);
  return {
    shown: (text: string) => (whole ? text : maskAddressSignatures(text)),
    hide: () => setWhole(false),
    button: signed ? (
      <button type="button" className="ui-button ui-button-sm" onClick={() => setWhole(!whole)}>
        {t(whole ? "toolDetail.hideAddress" : "toolDetail.showAddress")}
      </button>
    ) : null,
  };
}
