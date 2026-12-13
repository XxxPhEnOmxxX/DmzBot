# Identity in server mode

## Sub-features

- A server started with `DMZ_MODE=server` stops trusting the machine it runs on:
  every request needs a person's session, and `identity.db` holds the people,
  passwords, devices, sessions, script tokens, codes, links and the audit chain.
- The first owner is made on the server itself with `dmzbot owner create --email
  ADDRESS`, which prints a one-time link to `/configurar`. The page takes a name
  and password, then the mail server (from `DMZ_SIGNIN_SMTP_URL` or typed in),
  tests it, and ends with an emailed code.
- Owners and admins always sign in with a password and an emailed code.
  Members follow the server's rule, "Ask members for a code too", off by default.
- Admins invite people (Settings → People), see and end their sessions, require
  a password change, send a reset link and unlock accounts. Anyone changes their
  own password and e-mail, sees their devices and makes script tokens (Settings →
  Account). Sensitive actions ask for the password again, and the code where the
  person has one.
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
pnpm exec vitest run server/identity/routes.e2e.test.ts server/identity/server-mode.e2e.test.ts scripts/testing/browser-identity.e2e.test.ts
```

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
not through a real proxy. The audit page of identity events (`GET /api/identity/audit`, Settings → Data → Sign-in and account events) is covered by
`server/identity/audit.test.ts`, `server/identity/routes.e2e.test.ts` and `src/identity/IdentityAudit.dom.test.ts`; the chain itself is
checked by `dmzbot identity audit verify`.
