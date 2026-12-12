// What a server in server mode answers without a session (spec 2026-12-12, "Rotas públicas"), besides the app's static
// files. Anything else under /api needs one. None of these changes anything on a GET.
export const PUBLIC_IDENTITY_POSTS = [
  "/api/identity/sign-in",
  "/api/identity/sign-in/code",
  "/api/identity/sign-in/code/resend",
  "/api/identity/links/check",
  "/api/identity/invites/accept",
  "/api/identity/recovery",
  "/api/identity/recovery/complete",
  "/api/identity/unlock",
  "/api/identity/email/confirm",
  "/api/identity/setup",
  "/api/identity/setup/smtp",
  "/api/identity/setup/code",
] as const;
export type PublicIdentityPost = (typeof PUBLIC_IDENTITY_POSTS)[number];

// /api/brand is the deployment's name and icon, which the sign-in page shows; nothing in it is secret (decision of 2026-12-12).
export const PUBLIC_GETS = ["/api/health", "/api/brand", "/.well-known/dmzbot/environment"] as const;

export const publicIdentityPost = (path: string): PublicIdentityPost | null =>
  (PUBLIC_IDENTITY_POSTS as readonly string[]).includes(path) ? (path as PublicIdentityPost) : null;
