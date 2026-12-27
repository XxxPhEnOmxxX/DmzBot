// Security: the closed catalogue of actions that need a fresh reauthentication (spec 2026-12-12-07, Q61). An action that
// changes who can get in belongs here; adding one is a spec change.
export const SENSITIVE_ACTIONS = [
  "password.change",
  "email.change",
  "token.create",
  "messenger.link",
  "person.invite",
  "person.change",
  "person.require-password-change",
  "person.reset-link",
  "person.sign-out",
  "profile.create",
  "profile.change",
  "profile.delete",
  "policy.change",
  "smtp.change",
] as const;

export type SensitiveAction = (typeof SENSITIVE_ACTIONS)[number];

/** For 24 h after a password recovery, only the person's own password change stays open (Q58). */
export const blockedAfterRecovery = (action: SensitiveAction): boolean => action !== "password.change";
