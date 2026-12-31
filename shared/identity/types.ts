// The wire contract of server mode's identity: roles, states, and what each /api/identity route takes and answers.
// The server validates every request with these; the app uses the inferred types.
import { z } from "zod";

import { AUDIT_GROUPS } from "./audit-events.ts";
import { PERMISSIONS, permissionSchema, TOKEN_PERMISSIONS, type Permission } from "./permissions.ts";

export const roleSchema = z.enum(["owner", "admin", "member"]);
export type Role = z.infer<typeof roleSchema>;
/** The owner is created on the server's command line only; no request can grant it. */
export const assignableRoleSchema = z.enum(["admin", "member"]);
export type AssignableRole = z.infer<typeof assignableRoleSchema>;


export const personStateSchema = z.enum(["invited", "active", "disabled"]);
export type PersonState = z.infer<typeof personStateSchema>;
export const mfaExceptionSchema = z.enum(["follow", "always", "never"]);
export type MfaException = z.infer<typeof mfaExceptionSchema>;
/** Why a person is asked for a code: administrative permissions, the profile's rule, or an exception set for them. */
export type MfaReason = "permissions" | "profile" | "exception";

export const challengePurposeSchema = z.enum(["sign-in", "reauth", "setup"]);
export type ChallengePurpose = z.infer<typeof challengePurposeSchema>;
export const linkKindSchema = z.enum(["invite", "reset", "unlock", "email-confirm", "setup"]);
export type LinkKind = z.infer<typeof linkKindSchema>;

// Upper bounds only. The password rules live in server/identity/password.ts.
const email = z.string().trim().min(3).max(254);
const password = z.string().min(1).max(1024);
const name = z.string().trim().min(1).max(80);
const token = z.string().min(1).max(128);
const id = z.string().min(1).max(64);
const language = z.string().max(16);
const code = z.string().regex(/^\d{6}$/);

export const signInRequestSchema = z.strictObject({ email, password });
export const codeRequestSchema = z.strictObject({ challengeId: id, code });
export const resendRequestSchema = z.strictObject({ challengeId: id });
export const linkRequestSchema = z.strictObject({ token });
export const acceptInviteRequestSchema = z.strictObject({ token, name, password, language: language.optional() });
export const recoveryRequestSchema = z.strictObject({ email });
export const completeRecoveryRequestSchema = z.strictObject({ token, password });

export const smtpPresetSchema = z.enum(["google", "microsoft", "custom"]);
export type SmtpPreset = z.infer<typeof smtpPresetSchema>;
export const smtpSecuritySchema = z.enum(["tls", "starttls"]);
export type SmtpSecurity = z.infer<typeof smtpSecuritySchema>;
export const smtpSettingsSchema = z.strictObject({
  preset: smtpPresetSchema,
  host: z.string().trim().min(1).max(253),
  port: z.number().int().min(1).max(65_535),
  security: smtpSecuritySchema,
  user: z.string().trim().max(254),
  /** Write-only. Absent keeps the saved one. */
  password: z.string().min(1).max(1024).optional(),
  from: z.string().trim().min(3).max(320),
});
export type SmtpSettingsInput = z.infer<typeof smtpSettingsSchema>;

export const setupRequestSchema = z.strictObject({ token, name, password, language: language.optional() });
/** `smtp` is absent when the server's environment already names the mail server. */
export const setupSmtpRequestSchema = z.strictObject({ token, smtp: smtpSettingsSchema.optional() });
export const setupCodeRequestSchema = z.strictObject({ token, code });

export const reauthRequestSchema = z.strictObject({ password });
export const changePasswordRequestSchema = z.strictObject({ currentPassword: password, newPassword: password });
export const changeEmailRequestSchema = z.strictObject({ email });
/** A person's own language: a tag such as "pt-br", or empty for automatic (the server's, else the browser's). */
export const changeLanguageRequestSchema = z.strictObject({ language: language.regex(/^([a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3})?$/) });
/** A person's own name: runs of spaces, tabs and line breaks become one space, and no control or direction mark stays. */
export const changeNameRequestSchema = z.strictObject({
  name: z.string().max(400).transform((raw) => raw.replace(/\s+/g, " ").trim())
    .pipe(name.refine((value) => !/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(value), "control characters")),
});
export const createTokenRequestSchema = z.strictObject({
  name,
  days: z.union([z.literal(30), z.literal(60), z.literal(90)]),
  /** What the token may do, never more than its owner holds; empty by default. */
  permissions: z.array(z.enum(TOKEN_PERMISSIONS as [Permission, ...Permission[]])).refine((list) => new Set(list).size === list.length, "duplicate").default([]),
});
/** What the person is to have once they come in: a place in a group, and channels to be invited to. */
export const arrivalSchema = z.strictObject({
  unit: id.optional(),
  role: z.enum(["member", "responsible"]).optional(),
  channels: z.array(id).max(20).refine((list) => new Set(list).size === list.length, "duplicate").optional(),
}).refine(({ unit, role }) => unit !== undefined || role === undefined, "a role with no group");
export type Arrival = z.infer<typeof arrivalSchema>;
/** `arrival` absent keeps what an earlier invitation of the same address asked; null drops it. */
export const inviteRequestSchema = z.strictObject({ email, profileId: id, arrival: arrivalSchema.nullable().optional() });
export const personPatchSchema = z.strictObject({
  profileId: id.optional(),
  mfaException: mfaExceptionSchema.optional(),
  state: z.enum(["active", "disabled"]).optional(),
});
export const policyPatchSchema = z.strictObject({
  /** null accepts any domain. */
  inviteDomain: z.string().trim().max(253).nullable().optional(),
});

/** The page asked of the identity audit: from the newest line back, `before` being the last line number already seen. */
export const AUDIT_PAGE_DEFAULT = 50;
export const AUDIT_PAGE_MAX = 100;
/** What narrows the audit: a person (as actor or target), a group of events and a period in epoch milliseconds. */
export const auditFilterSchema = z.strictObject({
  person: id.optional(),
  type: z.enum(AUDIT_GROUPS).optional(),
  from: z.coerce.number().int().min(0).optional(),
  to: z.coerce.number().int().min(0).optional(),
});
export const auditQuerySchema = auditFilterSchema.extend({
  before: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(AUDIT_PAGE_MAX).optional(),
});
export type AuditFilter = z.infer<typeof auditFilterSchema>;
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const profileInputSchema = z.strictObject({
  /** A factory profile keeps its own name; the server ignores this one for it. */
  name: z.string().trim().max(40),
  requiresCode: z.boolean(),
  permissions: z.array(permissionSchema).max(PERMISSIONS.length),
});
export const profilePatchSchema = profileInputSchema.extend({ updatedAt: z.number().int().min(0) });
export type ProfileInputRequest = z.infer<typeof profileInputSchema>;
export type ProfilePatchRequest = z.infer<typeof profilePatchSchema>;

export type SignInRequest = z.infer<typeof signInRequestSchema>;
export type CodeRequest = z.infer<typeof codeRequestSchema>;
export type AcceptInviteRequest = z.infer<typeof acceptInviteRequestSchema>;
export type SetupRequest = z.infer<typeof setupRequestSchema>;
export type CreateTokenRequest = z.input<typeof createTokenRequestSchema>;
export type InviteRequest = z.infer<typeof inviteRequestSchema>;
export type PersonPatch = z.infer<typeof personPatchSchema>;
export type PolicyPatch = z.infer<typeof policyPatchSchema>;

/** A password step's answer: in, or a code to type. `email` is masked. */
export type SignInResponse = { status: "done" } | { status: "code"; challengeId: string; email: string };
export interface LinkCheckResponse {
  kind: LinkKind;
  /** Masked. */
  email: string;
  serverName: string;
}
export interface MeResponse {
  person: { id: string; email: string; name: string; profile: ProfileRef };
  /** The account's language; empty is automatic. */
  language: string;
  /** What the profile gives now, as the server counts it; the screens show and hide by it. */
  permissions: Permission[];
  serverName: string;
  mfa: { required: boolean; reason: MfaReason | null };
  passwordChangedAt: number | null;
  mustChangePassword: boolean;
  session: { expiresAt: number; maxExpiresAt: number; reauthUntil: number | null };
  sensitiveBlockedUntil: number | null;
}
/** The profile as a person's line names it. A factory profile has no name of its own: the screen translates `kind`. */
export interface ProfileRef {
  id: string;
  kind: "owner" | "admin" | "member" | "custom";
  name: string;
}
export interface ProfileInfo extends ProfileRef {
  requiresCode: boolean;
  permissions: Permission[];
  people: number;
  updatedAt: number;
  /** Whether whoever asks may edit and delete it. */
  editable: boolean;
  /** Whether whoever asks may give it to someone. */
  assignable: boolean;
}
export interface DeviceInfo {
  id: string;
  label: string;
  platform: string;
  ipPrefix: string | null;
  lastSeenAt: number;
  current: boolean;
}
export interface ScriptTokenInfo {
  id: string;
  name: string;
  prefix: string;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
  permissions: Permission[];
}
/** `token` is in this answer and never again. */
export interface CreateTokenResponse {
  token: string;
  info: ScriptTokenInfo;
}
export interface PersonInfo {
  id: string;
  /** What the map knows them by. */
  key?: string;
  /** Until when the invitation of somebody still invited is good. */
  inviteUntil?: number;
  email: string;
  name: string;
  profile: ProfileRef | null;
  /** Whether whoever asks may act on this person. */
  manageable: boolean;
  state: PersonState;
  locked: boolean;
  mfaException: MfaException;
  mustChangePassword: boolean;
  lastSignInAt: number | null;
}
/** One line of the identity audit as an administrator reads it: what was written, with the names of the people it
 * mentions, and never the chain's hashes. `ipPrefix` is the address prefix, never the whole address. */
export interface AuditEvent {
  seq: number;
  at: number;
  /** A person's id, "cli" or "system". */
  actor: string;
  actorName: string | null;
  event: string;
  target: string | null;
  targetName: string | null;
  ipPrefix: string | null;
  details: Record<string, string | number | boolean | null>;
}
export interface AuditPage {
  events: AuditEvent[];
  /** The `before` of the next page, or null at the oldest line. */
  nextBefore: number | null;
}
export interface PolicyResponse {
  inviteDomain: string | null;
}
export interface SmtpResponse {
  configured: boolean;
  /** "env" when DMZ_SIGNIN_SMTP_URL decides; the fields are then read-only. */
  source: "env" | "settings" | null;
  settings: (Omit<SmtpSettingsInput, "password"> & { passwordConfigured: boolean }) | null;
  lastSentAt: number | null;
  lastError: string | null;
}
