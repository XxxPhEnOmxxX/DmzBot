import type { ReactNode } from "react";

import { SettingsRows } from "@/components/SettingsPrimitives";

/** The card a form or a list sits in on a Settings page, with the same inner padding as a row. */
export function Panel({ children }: { children: ReactNode }) {
  return <SettingsRows><div className="flex flex-col gap-3 px-4 py-3">{children}</div></SettingsRows>;
}
