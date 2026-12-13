# server/routes

New HTTP routes go here as modules. Do not add route `if` blocks to `server/index.ts`.
`scripts/testing/index-route-ratchet.test.ts` fails when `index.ts` gains a path guard. Moving a route out needs no
change there: the numbers are lowered at each release.

- A route module exports a factory with explicit dependencies, `createXRoutes(deps): RouteHandler`
  (same shape as `server/workspace-backup-http.ts`). It never imports `server/index.ts`.
- `index.ts` builds it next to its other wiring (one import, one `ROUTES.push(createXRoutes({...}))`);
  a module that needs no dependencies is listed in `ROUTES` in `table.ts` directly.
- A handler returns `PASS` when the request is not its own; returning anything else means it answered.
  Inside one module, keep a literal path ahead of a pattern that would also match it.
- `handleRequest` runs the table right after the auth gate, so handlers are already authenticated.
  Scope rules of local mode stay keyed by path in `server/request-auth.ts`.
- **A new `/api` route needs a line in `server/identity/route-permissions.ts`** (server mode): the method and the path
  pattern, and the rule that opens it (`public`, `account`, `base`, a permission, `service` or `off`). Without a line
  the route answers 403 `route_undeclared` to everyone, the owner included, and
  `scripts/testing/route-permission-ratchet.test.ts` fails. Choose the permission of its area; in doubt, the stricter
  one. A handler that needs more asks `may(auth, permission)`, never the `admin` scope.
- `RouteContext` carries `req`, `res`, `url`, `path`, `method`, `auth`, `json`, `readBody`; the rest is `deps`.
- Type-only imports must be `import type` (or an inline `type`): the server runs on type stripping, so
  a bare type import passes `tsc` and crashes at boot.
