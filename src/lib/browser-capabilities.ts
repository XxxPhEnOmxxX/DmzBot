import { browserCanRecord } from "./listening";

export const browserBase: DesktopCapabilities = {
  host: {
    platform: "other",
    label: "Browser",
    session: "unknown",
    packaged: false,
  },
  windowChrome: "native",
  screenPreview: {
    available: false,
    interaction: "none",
    reasonCode: "desktop-app-required",
  },
  dictation: {
    available: false,
    engine: "none",
    onDevice: false,
    reasonCode: "desktop-app-required",
  },
  localComputer: {
    available: false,
    support: "unsupported",
    enabled: false,
    status: "unavailable",
    reasonCode: "desktop-app-required",
  },
};

/** What a plain browser can do, judged now: dictation needs a page that may record (secure context, microphone API). */
export function browserCapabilities(): DesktopCapabilities {
  const available = browserCanRecord();
  return {
    ...browserBase,
    dictation: available
      ? { available, engine: "fish-audio", onDevice: false }
      : { available, engine: "fish-audio", onDevice: false, reasonCode: "microphone-unavailable" },
  };
}
