// The closed list of what the identity audit may record, by group. The Audit page filters by group, and the server
// writes no event that is not here, so a new kind of line is a visible change.
export const AUDIT_GROUPS = ["sessions", "people", "profiles", "security", "tokens", "cli", "agents", "org"] as const;
export type AuditGroup = (typeof AUDIT_GROUPS)[number];

export const AUDIT_EVENTS = {
  sessions: ["session.created", "session.ended", "sessions.ended"],
  people: ["person.created", "person.changed", "person.renamed", "invite.sent", "invite.cancelled", "invite.accepted", "invite.arrival-asked", "invite.arrival-dropped", "invite.arrival-done", "invite.arrival-refused", "account.locked", "account.unlocked", "identity.imported"],
  profiles: ["profile.created", "profile.changed", "profile.deleted"],
  security: [
    "signin.refused", "code.sent", "code.resent", "code.accepted", "code.failed", "code.refused", "reauth.done", "reauth.refused",
    "publiclink.switched-on", "publiclink.switched-off", "publiclink.validity-changed", "publiclink.created", "publiclink.updated",
    "publiclink.rotated", "publiclink.expiry-changed", "publiclink.revoked", "publiclink.expired",
    "password.changed", "password.change-required", "password.forgotten", "password.refused", "password.reset", "password.reset-link",
    "email.change-requested", "email.changed", "policy.changed", "smtp.changed",
  ],
  tokens: ["token.created", "token.revoked"],
  cli: ["owner.setup-link", "owner.recover-link", "owner.replaced", "setup.done", "setup.password", "team.applied", "team.exported"],
  agents: [
    "agents.work-paused", "agents.work-resumed", "agents.work-taken", "agents.address-added", "agents.address-changed", "agents.address-removed",
    "agents.link-created", "agents.link-accepted", "agents.link-approved", "agents.link-changed", "agents.link-paused", "agents.link-resumed",
    "agents.link-refused", "agents.link-ended", "agents.link-policy", "agents.link-rounds", "agents.link-wrote", "agents.denied", "agents.mandate-refused", "agents.mandate-changed", "agents.network-changed", "agents.network-denied",
    "agents.external-registered", "agents.external-responsible", "agents.external-revoked",
    "agents.resource-granted", "agents.resource-revoked", "agents.operator-granted", "agents.operator-revoked", "agents.line-read", "agents.line-guided", "agents.line-paused", "agents.line-resumed", "agents.line-cancelled", "agents.line-taken", "agents.line-returned", "agents.line-demand-changed", "agents.line-skill-undone",
    "agents.messenger-added", "agents.messenger-changed", "agents.messenger-account-changed", "agents.messenger-banned", "agents.messenger-signed-out", "agents.messenger-removed", "agents.messenger-linked", "agents.messenger-link-changed", "agents.messenger-unlinked", "agents.messenger-policy", "agents.messenger-templates-set", "agents.messenger-person-linked", "agents.messenger-person-unlinked", "agents.messenger-invited", "agents.messenger-invite-refused", "agents.messenger-contact-blocked", "agents.messenger-contact-unblocked", "agents.messenger-contact-forgotten", "agents.messenger-stop-asked", "agents.messenger-stop-returned", "agents.messenger-contact-registered", "agents.messenger-starts-released", "agents.messenger-transferred", "agents.messenger-result-untold",
    "agents.messenger-started", "agents.messenger-start-settled", "agents.messenger-starts-stopped", "agents.messenger-starts-resumed",
    "agents.messenger-group-activated", "agents.messenger-group-changed", "agents.messenger-group-stopped", "agents.messenger-group-refused", "agents.messenger-group-out", "agents.messenger-group-back", "agents.messenger-group-forgotten",
    "agents.messenger-trigger-added", "agents.messenger-trigger-changed", "agents.messenger-trigger-removed",
    "agents.provider-declared", "agents.provider-removed", "agents.provider-key-saved", "agents.provider-key-removed",
    "agents.internal-endpoint-declared", "agents.internal-endpoint-removed",
  ],
  org: ["org.unit-created", "org.unit-changed", "org.unit-activated", "org.unit-held", "org.unit-archived", "org.person-set", "org.person-removed", "org.coordinator-changed", "org.bot-moved", "org.context-changed", "org.reach-changed", "org.defaults-changed", "org.work-changed"],
} as const satisfies Record<AuditGroup, readonly string[]>;

export type AuditEventName = (typeof AUDIT_EVENTS)[AuditGroup][number];

export const isAuditGroup = (value: string): value is AuditGroup => (AUDIT_GROUPS as readonly string[]).includes(value);
