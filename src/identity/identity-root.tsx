import { useEffect, useState, type ReactNode } from "react";

import type { LinkCheckResponse, LinkKind } from "../../shared/identity/types";
import type { SessionState } from "@/lib/session";
import { endedBeforeReload } from "@/lib/session-ended";
import { CodePage } from "./CodePage";
import { ForgotPage } from "./ForgotPage";
import { identityPost, takeLinkToken } from "./identity-api";
import { InvitePage } from "./InvitePage";
import { LinkActionPage } from "./LinkActionPage";
import { LinkInvalidPage } from "./LinkInvalidPage";
import { ResetPage } from "./ResetPage";
import { SetupPage } from "./SetupPage";
import { SignInPage, type CodeChallenge } from "./SignInPage";

const LINK_PAGES: Record<string, LinkKind> = { "/convite": "invite", "/redefinir": "reset", "/desbloquear": "unlock", "/confirmar": "email-confirm", "/configurar": "setup" };
export const identityLinkKind = (pathname: string): LinkKind | null => LINK_PAGES[pathname] ?? null;

/** Where in the app a person lands once they have entered. */
export const enterApp = (): void => location.replace("/");
const toSignIn = (): void => location.replace("/");

/** Sign in, then the code, or the forgotten password. */
export function IdentityEntry({ serverName }: { serverName: string }) {
  const [view, setView] = useState<{ at: "sign-in" } | { at: "forgot" } | ({ at: "code" } & CodeChallenge)>({ at: "sign-in" });
  const [ended] = useState(endedBeforeReload);
  if (view.at === "forgot") return <ForgotPage serverName={serverName} onBack={() => setView({ at: "sign-in" })} />;
  if (view.at === "code") return <CodePage challengeId={view.challengeId} email={view.email} onDone={enterApp} onBack={() => setView({ at: "sign-in" })} />;
  return <SignInPage serverName={serverName} ended={ended} onDone={enterApp} onCode={(challenge) => setView({ at: "code", ...challenge })} onForgot={() => setView({ at: "forgot" })} />;
}

/** A mailed link: checked first, without spending it, then the screen its kind opens. */
function LinkRoute({ kind, token, serverName }: { kind: LinkKind; token: string | null; serverName: string }) {
  const [checked, setChecked] = useState<LinkCheckResponse | "invalid" | null>(null);
  useEffect(() => {
    if (!token) { setChecked("invalid"); return; }
    let active = true;
    void identityPost<LinkCheckResponse>("/api/identity/links/check", { token }).then((result) => {
      if (active) setChecked(result.ok && result.data.kind === kind ? result.data : "invalid");
    });
    return () => { active = false; };
  }, [kind, token]);
  if (checked === null) return null;
  if (checked === "invalid" || !token) return <LinkInvalidPage onSignIn={toSignIn} />;
  const name = checked.serverName || serverName;
  switch (kind) {
    case "invite": return <InvitePage token={token} email={checked.email} serverName={name} onDone={enterApp} />;
    case "reset": return <ResetPage token={token} email={checked.email} onSignIn={toSignIn} />;
    case "setup": return <SetupPage token={token} email={checked.email} serverName={name} onDone={enterApp} />;
    case "unlock":
    case "email-confirm": return <LinkActionPage kind={kind} token={token} email={checked.email} onSignIn={toSignIn} />;
  }
}

/** What `chooseRoot` shows before the app: a mailed link's page, or sign in. Null when the person has a session already. */
export function chooseIdentityRoot({ serverName, pathname, session }: { serverName: string; pathname: string; session: SessionState }): ReactNode | null {
  const kind = identityLinkKind(pathname);
  if (kind) return <LinkRoute kind={kind} token={takeLinkToken()} serverName={serverName} />;
  if (session.kind === "unauthenticated") return <IdentityEntry serverName={serverName} />;
  return null;
}
