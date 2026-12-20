import { t } from "@/lib/i18n";

export type CallCapabilityHelp = {
  label: string;
  reason: string;
};

const turnsNeedSecureMic = (): CallCapabilityHelp => ({
  label: t("call.capability.turnsNeedSecureMic"),
  reason: t("call.capability.turnsNeedSecureMicReason"),
});

const turnsNeedFishKey = (): CallCapabilityHelp => ({
  label: t("call.capability.turnsNeedFishKey"),
  reason: t("call.capability.turnsNeedFishKeyReason"),
});

const turnsNeedDeepSeekKey = (): CallCapabilityHelp => ({
  label: t("call.capability.turnsNeedDeepSeekKey"),
  reason: t("call.capability.turnsNeedDeepSeekKeyReason"),
});

export function callCapabilityHelp(
  capabilities: DesktopCapabilities,
  speechServiceAvailable: boolean,
  missingKey: "fish" | "deepseek" | null,
): CallCapabilityHelp | null {
  // A page that may not record is the one way dictation is missing here.
  if (!capabilities.dictation.available) return turnsNeedSecureMic();
  if (missingKey === "fish") return turnsNeedFishKey();
  if (missingKey === "deepseek") return turnsNeedDeepSeekKey();
  if (!speechServiceAvailable) {
    return {
      label: t("call.capability.serviceUnavailable"),
      reason: t("call.capability.serviceUnavailableReason"),
    };
  }
  return null;
}
