# Identity in server mode

## Sub-features

- A server started with `DMZ_MODE=server` stops trusting the machine it runs on:
  every request needs a person's session, and `identity.db` holds the people,
  passwords, devices, sessions, script tokens, codes, links and the audit chain.
- The first owner is made on the server itself with `dmzbot owner create --email
  ADDRESS`, which prints a one-time link to `/configurar`. The page takes a name
  and password, then the mail server (from `DMZ_SIGNIN_SMTP_URL` or typed in),
  tests it, and ends with an emailed code.
- Each person has one profile. A profile holds any of the 19 permissions of
  `shared/identity/permissions.ts`; Owner, Administrator and Member ship with the
  server, and the company makes its own (Settings → Profiles, `profiles.manage`).
  Whoever holds an administrative permission always signs in with a password and
  an emailed code; other profiles choose "Ask for a code at sign-in", off on
  Member.
- Whoever holds `people.manage` invites (Settings → People), picks the profile,
  sees and ends sessions, requires a password change, sends a reset link and
  unlocks accounts, never above their own permissions. Anyone changes their own
  password and e-mail, sees their devices and makes script tokens, each with the
  everyday permissions it may use (Settings → Account). Sensitive actions ask for
  the password again, and the code where the person has one.
- A route that is not in `server/identity/route-permissions.ts` is refused to
  everyone. What a person cannot use does not show; the Audit page
  (`audit.view`) filters the access events by person, type and period; only server activity exports CSV.
- Ten wrong passwords in 15 minutes lock the account and mail it an unlock link.
- `dmzbot owner recover` prints a reset link for the owner, and `dmzbot identity
  audit verify` checks the audit chain.

## Driving it

The whole walk is one script that boots a disposable server in server mode (with
a loopback mailbox standing in for the mail host) and checks each step:

```sh
node --experimental-strip-types server/testing/identity-acceptance.ts
```

It prints one `PASS` or `FAIL` line per step and exits 1 on the first failure:
the server starts in server mode; `owner create` prints the set-up link; the
set-up takes name, password and the emailed code; an invite is refused without
a fresh confirmation and accepted after it; the member accepts, signs in, and
cannot list people; ten wrong passwords lock the account and the unlock mail
goes out; requests without a session get 401 outside the public list; `identity
audit verify` confirms the chain.

The same server is covered in tests that boot it for real:

```sh
pnpm exec vitest run server/identity/routes.e2e.test.ts server/identity/server-mode.e2e.test.ts server/identity/authorization.e2e.test.ts scripts/testing/browser-identity.e2e.test.ts
```

## Profiles walk

`server/identity/authorization.e2e.test.ts` walks it on a real server with a
loopback mailbox: the owner makes "Financeiro" with `audit.view` and
`usage.manage`, invites a person, who signs in with the emailed code, opens
usage and is refused in providers with the permission named; the owner adds
`providers.manage` and the same session passes on the next request. It also
checks each area against the others, the field rules of `/api/config` and of a
bot, the event stream of each person and the streams closing when a profile
changes.

By hand, with the server of the next section, on three people of different
profiles (for example Owner, Member and a company profile):

1. In Settings → Profiles, duplicate Member, call it "Finance", turn on "Usage
   and limits" and save: the code rule locks on.
2. In Settings → People, invite a second address into it and accept the invite.
3. Signed in as that person: only the pages of the profile show; a direct link
   to another says there is no access.
4. As the owner, add a permission to the profile: the other session gets the new
   page without signing in again. Change the person's profile: their session
   ends.
5. In Settings → Audit, filter by that person; the access events offer no export.

`server/identity/routes.e2e.test.ts` walks the HTTP routes with cookies, and
`scripts/testing/browser-identity.e2e.test.ts` opens the served pages in a
browser. `server/testing/identity-server.ts` is the fixture they share.

To drive it by hand, start an isolated server with
the server-mode variables the script uses (`DMZ_MODE=server`, `DMZ_PUBLIC_URL`,
`DMZ_SERVER_NAME`, `DMZ_SIGNIN_SMTP_URL`, `DMZ_SIGNIN_SMTP_FROM`, see
`verificationServerEnvironment` in `scripts/control-dmz.ts`), run `dmzbot owner
create --email ADDRESS --data-dir DIR` against the fixture's data directory, and
open the printed link. The pages are `/configurar`, `/convite`, `/redefinir`,
`/desbloquear` and `/confirmar`; the screens themselves are in the gallery
`identity-preview.html` (`pnpm dev`, then `/identity-preview.html?view=sign-in`;
`skin=daylight`, `lang=pt-BR` and `long=1` are accepted).

## Not proven here

The mail is a loopback mailbox: that a real mail host accepts the message, and
that TLS to it holds, are not exercised (`server/identity/smtp-config.test.ts`
covers STARTTLS and TLS against a local server with a test certificate). The
HTTPS and the `__Host-` cookies are checked behind a forwarded `https` header,
not through a real proxy. The audit of identity events (`GET /api/identity/audit`, and its filters) is covered by
`server/identity/audit.test.ts` and `server/identity/routes.e2e.test.ts`; the chain itself is
checked by `dmzbot identity audit verify`. The screens are covered by the tests beside them in `src/identity/`.
