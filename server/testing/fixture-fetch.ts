// A server-mode fixture from the outside: the environment its launchers add, and a test's request as the company's
// reverse proxy hands it over, with the public host, origin and scheme and one seeded person's session cookie. `fetch`
// cannot make that request: undici drops the Host header (experiment of Q313).
import { request } from "node:http";

import { TEST_BOX_HOOK_ENV } from "../bot-box/test-box-hook.ts";

/** The address a server-mode fixture believes it is served at. Nothing resolves it. */
export const FIXTURE_PUBLIC_URL = "https://dmz.example.test";

/** What every launcher adds in server mode. Nothing the parent shell sets crosses, and the
 * sign-in mail goes to a port nobody listens on. The test build's fake box (server/bot-box/test-box-hook.ts) stays off
 * unless the caller hands in a well-formed key; this sets none. */
export function serverModeEnvironment(parentEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const key = parentEnv[TEST_BOX_HOOK_ENV] ?? "";
  return {
    DMZ_PUBLIC_URL: FIXTURE_PUBLIC_URL,
    DMZ_SIGNIN_SMTP_URL: "smtp://127.0.0.1:9",
    DMZ_SIGNIN_SMTP_FROM: "DmzBot <noreply@acme.test>",
    // A fixture's bots are fakes, and the sandbox is mandatory everywhere else (ADR 0024, 4). A test of the box itself
    // names DMZ_BOT_BOX over this, or starts the box itself.
    DMZ_BOT_BOX: parentEnv.DMZ_BOT_BOX === "required" ? "required" : "0",
    ...(/^[A-Za-z0-9_-]{32,}$/.test(key) ? { [TEST_BOX_HOOK_ENV]: key } : {}),
    // Their refusals are the server's (server/personal-connections-test-hook.ts).
    ...(parentEnv.DMZ_TEST_COMPANY_APPS === "1" ? { DMZ_TEST_COMPANY_APPS: "1" } : {}),
    ...(parentEnv.DMZ_TEST_PERSONAL_BOX === "1" ? { DMZ_TEST_PERSONAL_BOX: "1" } : {}),
  };
}

export interface FixtureAnswer {
  status: number;
  /** The JSON body, the text when it is not JSON, or `{}` when there is none. */
  body: any;
}

/** Whose session a request carries: a seeded person (or anything with its cookie), or `null` for nobody's. */
export type FixtureCaller = { cookie: string } | null;

/** `as` overrides whose request it is; `signal` gives it up, as it would a `fetch`. */
export type FixtureApi = (method: string, path: string, body?: unknown, options?: { as?: FixtureCaller; signal?: AbortSignal }) => Promise<FixtureAnswer>;

/** What the company's reverse proxy hands the server with a request from `caller`: the public host, origin and scheme,
 * and the person's session cookie, or none for `null`. */
export function proxyHeaders(caller: FixtureCaller): Record<string, string> {
  const publicUrl = new URL(FIXTURE_PUBLIC_URL);
  return {
    host: publicUrl.host, origin: publicUrl.origin, "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.7",
    "sec-fetch-site": "same-origin",
    ...(caller ? { cookie: caller.cookie } : {}),
  };
}

/** `api(method, path, body, { as })` against the server listening at `url`, as `person` unless `as` says otherwise. */
export function fixtureApi(url: string, person: FixtureCaller): FixtureApi {
  const ask = plainApi(url, person);
  return async (method, path, body, options) => {
    const answer = await ask(method, path, body, options);
    if (madeGroup(method, path, answer)) await activateGroup(ask, answer.body.unit.id, options);
    return answer;
  };
}

/** A group is born being put together, and holds its bots (2026-12-27-88): a test's group is one that works already. */
export async function activateGroup(ask: FixtureApi, group: string, options?: Parameters<FixtureApi>[3]): Promise<void> {
  const operations = [{ op: "activate_unit", group }];
  const { mark } = (await ask("POST", "/api/studio/preview", { operations }, options)).body;
  const active = await ask("POST", "/api/studio/apply", { operations, mark }, options);
  if (active.status !== 200) throw new Error(`the test's group could not be activated: ${JSON.stringify(active.body)}`);
}

function plainApi(url: string, person: FixtureCaller): FixtureApi {
  const { hostname, port } = new URL(url);
  return  (method, path, body, options = {}) => new Promise<FixtureAnswer>((resolve, reject) => {
    const caller = options.as === undefined ? person : options.as;
    const text = body === undefined ? undefined : JSON.stringify(body);
    const req = request({
      host: hostname, port: Number(port), method, path, timeout: 30_000,
      ...(options.signal ? { signal: options.signal } : {}),
      headers: {
        ...proxyHeaders(caller),
        ...(text === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)) }),
      },
    }, (res) => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (raw += chunk));
      res.on("end", () => {
        let parsed: unknown = raw ? raw : {};
        try { parsed = JSON.parse(raw); } catch { /* not JSON: the text, or {} */ }
        resolve({ status: res.statusCode ?? 0, body: parsed });
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error(`${method} ${path} did not answer`)));
    req.on("error", reject);
    req.end(text);
  });
}

/** The header of a request whose group is to stay as it is born. */
export const STAYS_ASSEMBLING = "x-test-assembling";

/** Whether this request made a group by the groups' own route. */
export const madeGroup = (method: string, path: string, answer: { status: number }): boolean =>
  method === "POST" && path === "/api/org/units" && answer.status >= 200 && answer.status < 300;

/** `fetch(url, init)` through the reverse proxy as `caller` (`null` for nobody), for a test that reads more of the answer
 * than `api()` gives: its headers, a byte range, a binary body. The test's own headers win over the proxy's; a redirect
 * is answered, never followed; the body is read whole, so a stream goes through `openSse`. A group it makes is activated,
 * as `api()` does. */
export async function fixtureFetch(url: string, init: RequestInit, caller: FixtureCaller): Promise<Response> {
  const answer = await plainFetch(url, init, caller);
  const { origin, pathname } = new URL(url);
  if (caller && !new Headers(init.headers).has(STAYS_ASSEMBLING) && madeGroup(init.method ?? "GET", pathname, answer)) {
    await activateGroup(plainApi(origin, caller), ((await answer.clone().json()) as { unit: { id: string } }).unit.id);
  }
  return answer;
}

function plainFetch(url: string, init: RequestInit, caller: FixtureCaller): Promise<Response> {
  const { hostname, port, pathname, search } = new URL(url);
  const own: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => { own[name] = value; });
  const body = init.body;
  if (body != null && typeof body !== "string" && !(body instanceof Uint8Array) && !(body instanceof ArrayBuffer)) {
    throw new Error("fixtureFetch sends a string or bytes as the body");
  }
  const bytes = body == null ? undefined : typeof body === "string" ? Buffer.from(body) : Buffer.from(body instanceof ArrayBuffer ? new Uint8Array(body) : body);
  return new Promise<Response>((resolve, reject) => {
    const req = request({
      host: hostname, port: Number(port), method: init.method ?? "GET", path: pathname + search, timeout: 30_000,
      ...(init.signal ? { signal: init.signal } : {}),
      headers: {
        ...proxyHeaders(caller),
        ...(bytes === undefined ? {} : { "content-length": String(bytes.length) }),
        ...own,
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(res.headers)) {
          for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) headers.append(name, one);
        }
        const status = res.statusCode ?? 0;
        resolve(new Response([101, 204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, statusText: res.statusMessage ?? "", headers }));
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error(`${init.method ?? "GET"} ${pathname} did not answer`)));
    req.on("error", reject);
    req.end(bytes);
  });
}
