import { serverErrorText } from "./server-error";
import { serverFetch } from "./relay-server";

export interface EnvironmentDescriptor {
  environmentId: string;
  label: string;
  platform: string;
  version: string;
  capabilities: { remoteSessions: true; selfUpdate: "desktop-managed" | "operator"; emailSignIn?: boolean; sharedComputers?: true; cloudHome?: true; cloudTeam?: true; identity?: boolean };
}

/** A Team Cloud's session: the team and this person's role in it (owner, admin or member). */
export interface TeamSession { id: string; name: string; role: string }

export type SessionState =
  | { kind: "loopback"; trust?: "service"; speaker?: string }
  | { kind: "session"; id: string; label: string; email?: string; scopes: string[]; expiresAt: number; cloudGuest?: true; openedThreads?: string[]; reactor?: string; speaker?: string; team?: TeamSession; teamSignIn?: string }
  | { kind: "unauthenticated"; error: string; errorKey?: string }
  | { kind: "unreachable"; error: string };

type SessionProfile = { name?: string; email?: string; avatarUrl?: string };

/** The sidebar's "you". The configured profile is the owner's: an admin (the owner on a My Cloud) keeps it, and a Team
 * Cloud already sends each person their own. Anyone else sees their own email, never the owner's name or picture. */
export function profileForSession(profile: SessionProfile | undefined, sessionState: SessionState | null): SessionProfile | undefined {
  if (!sessionState) return undefined;
  if (sessionState.kind !== "session") return sessionState.kind === "loopback" ? profile : undefined;
  if (sessionState.team || sessionState.scopes.includes("admin")) return profile;
  const email = sessionState.email;
  if (!email?.trim()) return undefined;
  return profile?.email?.trim().toLowerCase() === email.trim().toLowerCase() ? profile : { email };
}

export async function readSessionState(fetchImpl: typeof serverFetch = serverFetch): Promise<SessionState> {
  let res: Response;
  try {
    res = await fetchImpl("/api/auth/session", { credentials: "same-origin" });
  } catch (error) {
    return { kind: "unreachable", error: error instanceof Error ? error.message : String(error) };
  }
  const body: unknown = await res.json().catch(() => ({}));
  const record = Object(body) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) {
    const fallback = typeof record.error === "string" ? record.error : `${res.status}`;
    const errorKey = typeof record.errorKey === "string" && record.errorKey.startsWith("serverError.") ? record.errorKey : undefined;
    return { kind: "unauthenticated", error: serverErrorText(body, fallback), ...(errorKey ? { errorKey } : {}) };
  }
  if (!res.ok) return { kind: "unreachable", error: `${res.status} ${res.statusText}` };
  if (record.kind === "session" && typeof record.id === "string") {
    return {
      kind: "session",
      id: record.id,
      label: typeof record.label === "string" ? record.label : "",
      ...(typeof record.email === "string" ? { email: record.email } : {}),
      scopes: Array.isArray(record.scopes) ? record.scopes.filter((s): s is string => typeof s === "string") : [],
      expiresAt: typeof record.expiresAt === "number" ? record.expiresAt : 0,
      ...(typeof record.reactor === "string" ? { reactor: record.reactor } : {}),
      ...(typeof record.speaker === "string" ? { speaker: record.speaker } : {}),
      ...(typeof record.teamSignIn === "string" ? { teamSignIn: record.teamSignIn } : {}),
      ...(teamSessionOf(record.team) ? { team: teamSessionOf(record.team)!, openedThreads: Array.isArray(record.openedThreads) ? record.openedThreads.filter((id): id is string => typeof id === "string") : [] } : {}),
      ...(record.cloudGuest === true ? {
        cloudGuest: true as const,
        openedThreads: Array.isArray(record.openedThreads) ? record.openedThreads.filter((id): id is string => typeof id === "string") : [],
      } : {}),
    };
  }
  return record.trust === "service" ? { kind: "loopback", trust: "service" } : { kind: "loopback", ...(typeof record.speaker === "string" ? { speaker: record.speaker } : {}) };
}

function teamSessionOf(value: unknown): TeamSession | null {
  const team = Object(value) as { id?: unknown; name?: unknown; role?: unknown };
  return typeof team.id === "string" && typeof team.name === "string" && typeof team.role === "string" ? { id: team.id, name: team.name, role: team.role } : null;
}

export function isOwnerOrAdmin(state: SessionState | null): boolean {
  if (!state) return false;
  return state.kind === "loopback" ? state.trust !== "service" : state.kind === "session" && state.scopes.includes("admin");
}
