// What is being edited on Settings → Profiles. A draft outlives the editor (the person may look elsewhere and come back)
// and is dropped with the Settings window: nothing asks to confirm leaving.
import { useSyncExternalStore } from "react";

import { t } from "@/lib/i18n";
import { isAdministrative, PERMISSIONS, type Permission } from "../../shared/identity/permissions";
import type { ProfileInfo } from "../../shared/identity/types";

export interface ProfileFields {
  name: string;
  requiresCode: boolean;
  permissions: Permission[];
}
/** `updatedAt` is the version the edit started from: the server refuses a save over a newer one. */
export type ProfileDraft = ProfileFields & { updatedAt: number };

const NEW_PROFILE = "new";
const EMPTY: ProfileDraft = { name: "", requiresCode: false, permissions: [], updatedAt: 0 };
const drafts = new Map<string, ProfileDraft>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function clearProfileDrafts(): void { drafts.clear(); emit(); }
/** Fills the new profile's draft, for Duplicate. */
export function seedNewProfile(fields: ProfileFields): void { drafts.set(NEW_PROFILE, { ...fields, updatedAt: 0 }); emit(); }

/** A factory profile has no name of its own until the company gives one: it is shown translated. */
export const profileName = (profile: Pick<ProfileInfo, "kind" | "name">): string =>
  profile.kind === "custom" || profile.name ? profile.name : t(`identity.role.${profile.kind}` as "identity.role.owner");

/** A profile with any administrative permission asks for the code, whatever was chosen. */
export const codeLocked = (permissions: readonly Permission[]): boolean => permissions.some(isAdministrative);

const same = (a: ProfileFields, b: ProfileFields) => a.name === b.name
  && (codeLocked(a.permissions) || a.requiresCode) === (codeLocked(b.permissions) || b.requiresCode)
  && a.permissions.length === b.permissions.length && a.permissions.every((permission) => b.permissions.includes(permission));

/** The draft of `profile` (null: a new one), or what is saved while nothing was changed. */
export function useProfileDraft(profile: ProfileInfo | null) {
  const key = profile?.id ?? NEW_PROFILE;
  const saved: ProfileDraft = profile
    ? { name: profile.name, requiresCode: profile.requiresCode, permissions: profile.permissions, updatedAt: profile.updatedAt }
    : EMPTY;
  const held = useSyncExternalStore(subscribe, () => drafts.get(key));
  const draft = held ?? saved;
  const set = (patch: Partial<ProfileFields>) => {
    const next = { ...draft, ...patch };
    if (same(next, saved)) drafts.delete(key); else drafts.set(key, next);
    emit();
  };
  return {
    draft,
    changed: held !== undefined && !same(held, saved),
    setName: (name: string) => set({ name }),
    setRequiresCode: (requiresCode: boolean) => set({ requiresCode }),
    togglePermission: (permission: Permission) => {
      const on = new Set(draft.permissions);
      if (!on.delete(permission)) on.add(permission);
      set({ permissions: PERMISSIONS.filter((each) => on.has(each)) });
    },
    discard: () => { drafts.delete(key); emit(); },
  };
}
