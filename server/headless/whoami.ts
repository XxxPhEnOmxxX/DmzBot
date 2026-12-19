// Who the commands go as: the server, and whose token this is.
import type { VerbContext, VerbOutcome } from "./context.ts";

type Rec = Record<string, any>;

/** What GET /api/auth/session says about the person, in the words the commands use. */
export function sessionPerson(session: Rec | null | undefined): { email?: string; profile?: string } {
  const profile = session?.person?.profile;
  const name: unknown = profile?.name || profile?.kind;
  return { ...(typeof session?.email === "string" ? { email: session.email } : {}), ...(typeof name === "string" ? { profile: name } : {}) };
}

/** `ana@acme.test (member), with the token "CI" until 2027-01-02`. */
export function describeSession(session: Rec): { who: string; token: string } {
  const { email, profile } = sessionPerson(session);
  const until = typeof session.expiresAt === "number" ? ` until ${new Date(session.expiresAt).toISOString().slice(0, 10)}` : "";
  return { who: `${email ?? "an unnamed person"}${profile ? ` (${profile})` : ""}`, token: `with the token "${session.label || "unnamed"}"${until}` };
}

export async function whoamiVerb(ctx: VerbContext): Promise<VerbOutcome> {
  const client = await ctx.client();
  const [session, environment] = await Promise.all([
    client.json<Rec>("/api/auth/session"),
    client.json<Rec>("/.well-known/dmzbot/environment").catch(() => ({} as Rec)),
  ]);
  const { who, token } = describeSession(session);
  return {
    result: { ok: true, url: client.baseUrl, server: { label: environment.label, environmentId: environment.environmentId }, botShell: ctx.botShell,
      ...sessionPerson(session), token: session.label, ...(session.expiresAt !== undefined ? { expiresAt: session.expiresAt } : {}) },
    exitCode: 0,
    human: [`${ctx.botShell ? "In this bot's shell: " : ""}You are ${who} on ${environment.label ? `"${environment.label}" ` : ""}(${client.baseUrl}), ${token}.`],
  };
}
