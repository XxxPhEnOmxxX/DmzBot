# Identity in server mode

## Sub-features

- A server never trusts the machine it runs on:
  every request needs a person's session, and `identity.db` holds the people,
  passwords, devices, sessions, script tokens, codes, links and the audit chain.
- The first owner is made on the server itself with `dmzbot owner create --email
  ADDRESS`, which prints a one-time link to `/configurar`. The page takes a name
  and password, then the mail server (from `DMZ_SIGNIN_SMTP_URL` or typed in),
  tests it, and ends with an emailed code.
- Each person has one profile. A profile holds any of the 18 permissions of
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
- Conversations, memory and bots are each person's ([ADR 0011](../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md)).
  No permission opens another person's conversation, and there is none everyone
  reads: a bot's main one is whoever made it's, one a bot opens follows the room
  or conversation it came from, and a routine's is the bot's owner's when it
  starts. Whoever holds `bots.manage` decides who uses each bot and sees its
  settings, not its conversations. Everyone has a DmzBot of their own.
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
pnpm exec vitest run server/identity/routes.e2e.test.ts server/identity/server-mode.e2e.test.ts server/identity/authorization.e2e.test.ts server/identity/per-person.e2e.test.ts server/browser/cdp/s4-identity.e2e.test.ts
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

## Per-person privacy walk

`server/identity/per-person.e2e.test.ts` walks it on a real server: two members
and an administrator with the eleven administrative permissions use the same
bot, and each route, live or replayed stream and search gives a person their own
conversations only. It also covers the bot's main conversation, the ones a bot
opens from a room or from a chat, a routine's before and after the bot changes
hands, the owner's questions, mentions and presence, a changed address, and a
person turned off and back on. The rule itself is in `server/audience.test.ts`
and `server/host/conversation-person.test.ts`, which also hold the cases the
walk does not reach: a bot with no owner, and a conversation kept from before
anybody was recorded on it.

By hand, with the same server, on four people: Ana and Beto as Member, Caio as
Member, and Gina with a profile that holds `bots.manage`. One browser profile
each, so their sessions stay apart.

1. Ana makes a bot and writes in its main conversation. Nobody but Ana and Gina
   has the bot in the sidebar.
2. Gina opens the bot: its settings show, its conversation is empty. Under "Who
   can see it" she gives Beto "Can chat" and Caio "Can view".
3. Beto gets the bot at once and opens it empty. He writes, and only his own
   line is there; searching for a word of Ana's finds nothing. No conversation
   is called "Shared chat", and no control offers to share one.
4. Caio opens the bot: it says he can view it and not chat, and does not ask
   for a first message.
5. Copy the id of Ana's conversation from its menu, and open
   `/api/threads/<id>/messages` in Beto's window: 404, the same as for an id no
   conversation has.
6. From the bot's menu, Gina makes Beto the owner. Ana keeps her conversation
   and still edits the bot; Beto does not receive it. Server activity lists the
   change.
7. In a room with the bot, Ana and Beto both write and both read. Each person's
   "About you" in Settings is their own.
8. Signed in as the owner, Settings has no Import & export and a search for
   "backup" does not offer it: in server mode a backup is made outside the app.
9. Ana changes her e-mail, then signs in again: conversations, memory and bots
   are still hers.

Check it in Midnight and Daylight, wide and at 390px. The owner picker, the
access list, the mentions and the presence, with long names and every state, are
in the gallery `people-preview.html`.

## A bot's data, per person

`server/data/per-layer.e2e.test.ts` walks two people, the owner, someone who
manages bots and a room, on one bot. Each person's tables and Data sheet stay in
their own conversations with it, and a room's in the room: by turn, by the Data
tab and all its routes, by a bot's page, by a live stream and a resumed one, and
by the files a load reads and an export writes.

```sh
pnpm exec vitest run server/data/per-layer.e2e.test.ts
```

By hand: sign two people in, ask the same bot in each one's private conversation
to load a different file, and open the **Data** tab in both. Each shows only its
own tables. A result shown in a room keeps its title, SQL and chart there, with
no **Open in Data** link.

## The fixture

`server/identity/routes.e2e.test.ts` walks the HTTP routes with cookies, and
`server/browser/cdp/s4-identity.e2e.test.ts` opens the served pages in a
browser. `server/testing/identity-server.ts` is the fixture they share.

To drive it by hand, start an isolated server with
the server-mode variables the script uses (`DMZ_PUBLIC_URL`,
`DMZ_SERVER_NAME`, `DMZ_SIGNIN_SMTP_URL`, `DMZ_SIGNIN_SMTP_FROM`, see
`verificationServerEnvironment` in `scripts/control-dmz.ts`), run `dmzbot owner
create --email ADDRESS --data-dir DIR` against the fixture's data directory, and
open the printed link. The pages are `/configurar`, `/convite`, `/redefinir`,
`/desbloquear` and `/confirmar`; the screens themselves are in the gallery
`identity-preview.html` (`pnpm dev`, then `/identity-preview.html?view=sign-in`;
`skin=daylight`, `lang=pt-BR` and `long=1` are accepted).

## Not proven here

This machine's own callers (loopback, and the `service` trust a bot's shell has)
still read every conversation until change 2026-12-13-05; the privacy walk is
about people's sessions. A webhook's conversation is covered by the same rule as
a routine's in unit tests, not end to end.

The mail is a loopback mailbox: that a real mail host accepts the message, and
that TLS to it holds, are not exercised (`server/identity/smtp-config.test.ts`
covers STARTTLS and TLS against a local server with a test certificate). The
HTTPS and the `__Host-` cookies are checked behind a forwarded `https` header,
not through a real proxy. The audit of identity events (`GET /api/identity/audit`, and its filters) is covered by
`server/identity/audit.test.ts` and `server/identity/routes.e2e.test.ts`; the chain itself is
checked by `dmzbot identity audit verify`. The screens are covered by the tests beside them in `src/identity/`.
