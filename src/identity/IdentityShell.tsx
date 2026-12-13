import type { ReactNode } from "react";

import { BrandSignature } from "@/components/BrandSignature";

/** The frame of every screen a visitor sees before they have a session: the MegaDmz signature and one column of 420px at
 * most, centred on the app's surface (DESIGN.md §17). */
export function IdentityShell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-start justify-center bg-app px-4 py-10 text-ink min-[480px]:items-center">
      <div className="w-full max-w-[420px]">
        <BrandSignature width={160} className="mb-8" />
        {children}
      </div>
    </main>
  );
}

export const primaryButton = "ui-button ui-button-md ui-button-primary w-full";
export const quietButton = "ui-button ui-button-md ui-button-ghost w-full";
