# Browser WebSocket delivery

A paired or signed-in direct browser receives live chat updates over a WebSocket
on `/api/events`; commands still go over HTTP. The socket becomes live after a
valid hello. After three seconds visible and online without a hello, or after a
disconnect, the browser reconnects with backoff and resumes from its last
committed cursor.

The event stream (SSE) on the same path stays the fallback. A browser whose first
socket never says hello (a proxy that blocks upgrades, or a browser this server
keeps on the event stream, such as one that is not paired)
switches to the event stream for the rest of the page's life. A browser whose
socket has worked before switches after three failed handshakes in a row.

The server authorization and revocation check (a signed-out session closes its feed and is refused on reconnect):

```sh
pnpm vitest run server/identity/event-socket.e2e.test.ts
```
