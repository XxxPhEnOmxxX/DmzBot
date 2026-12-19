# Open a chat from outside the app

Open a chat row's **···** menu in the sidebar (in Advanced mode) and use the
copy items. A dashboard, a browser bookmark, or a script can bring the person
straight to the right conversation in the web app.

## The web link

When the server has a public address (a custom domain in Settings), the menu
also offers **Copy link (HTTPS)** (or **HTTP**). It copies the web app's address
with the chat in the query string:

```text
https://<your-server>/?thread=<thread-id>&bot=<bot-id>
```

Opening it loads the web app, takes `thread` and `bot` out of the address bar,
and opens that chat. `bot` names who owns the thread (a bot id or a room id). It
is optional when opening: a bare `?thread=<thread-id>` resolves against the
chats the person can see, the same way a pasted in-app reference does.

## The in-app reference

**Copy link** copies a `dmzbot://` reference. It is for pasting into another
chat, a note, or a bot message, where it becomes a link to that conversation
(it is not an address a browser can open):

```text
dmzbot://thread/<thread-id>?bot=<bot-id>
dmzbot://bot/<bot-id>
```

- **`dmzbot://thread/<thread-id>?bot=<bot-id>`** — one exact chat. Written by
  **Copy link** with the owner; the app checks it strictly, so if the thread is
  not that bot's, nothing opens.
- **`dmzbot://bot/<bot-id>`** — the bot's current conversation, exactly as
  clicking the bot in the sidebar opens it: with threads hidden, its main
  thread, the one the person chose or else its oldest open conversation. A
  room's id works here too.

## What opening one does

- Opens the named chat and reveals its row in the sidebar. **Nothing else**: it
  never sends a message, interrupts a running turn, or starts a new
  conversation.
- Works from any page — the team map, Routines, a room — and leaves it for the
  chat. Settings and the keyboard shortcuts list close so the chat is not
  hidden behind them.
- If the web app is still loading, the link waits until the bots and chats have
  loaded, so a fresh tab opened from a bookmark still finds its chat.
- Unknown or mismatched ids show a short notice in the chat instead of opening
  anything: "That bot is no longer here." for an unknown bot link; "That thread
  is no longer here." for an unknown thread, or, when the link names a bot that
  exists, "That thread is no longer here. Showing <bot> instead." — the app
  moves to that bot, the same way a dead in-app thread reference behaves.

## Settings links in a chat

A bot (or a person) can write `dmzbot://settings/<page>` in a message. The chat
shows it as a button that opens that page of Settings. The page is a short
lowercase word, one of: `overview`, `devices`, `ai`, `bots`, `desktops`,
`vault`, `usage`, `transfer`, `storage`, `data`, `people`, `security`,
`profiles`, `audit`, `installations`, `features`, `account`, `app`, `general`,
`appearance`, `privacy`. Some pages show only to people allowed to use them. An
unknown page shows the link text without a button.
