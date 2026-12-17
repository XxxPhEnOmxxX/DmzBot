// A body can take minutes to arrive (2026-12-17-26): a session ended or a person deactivated meanwhile writes nothing.
import { existsSync, readdirSync, statSync } from "node:fs";
import { request } from "node:http";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string;
let seeded = 0;
beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
}, 60_000);
afterAll(async () => { await server?.stop(); });

const person = async () => {
  const cookie = server.cookieFor([]);
  const email = `person${++seeded}@example.test`;
  const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
  return { cookie, id: people.find((one) => one.email === email)!.id };
};
const stored = (): string[] => {
  const root = join(dirname(server.dumpPath), "attachments");
  return existsSync(root) ? (readdirSync(root, { recursive: true }) as string[]).filter((name) => statSync(join(root, name)).isFile()).sort() : [];
};

/** Sends the first half of `body`, runs `between`, then sends the rest. */
async function upload(path: string, type: string, body: Buffer, cookie: string, between: () => Promise<unknown>): Promise<number> {
  const port = Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]);
  const req = request({ host: "127.0.0.1", port, method: "POST", path, headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https",
    origin: "https://dmz.example.test", "sec-fetch-site": "same-origin", cookie, "content-type": type, "content-length": String(body.length) } });
  const status = new Promise<number>((resolve, reject) => { req.on("response", (res) => { res.resume(); resolve(res.statusCode!); }); req.on("error", reject); });
  req.write(body.subarray(0, body.length / 2));
  await new Promise((resolve) => setTimeout(resolve, 750));
  await between();
  req.end(body.subarray(body.length / 2));
  return status;
}

const ROUTES = [
  { what: "a picture", path: "/api/attachments", type: "image/png" },
  { what: "a file", path: "/api/files?name=notes.txt", type: "text/plain" },
];
const ENDINGS = [
  { how: "their session is ended", end: (id: string) => server.answer("POST", `/api/identity/people/${id}/sign-out`, owner, {}, {}) },
  { how: "they are deactivated", end: (id: string) => server.answer("PATCH", `/api/identity/people/${id}`, owner, {}, { state: "disabled" }) },
];

describe("an upload whose sender loses access while it arrives", () => {
  let n = 0;
  for (const route of ROUTES) {
    const body = () => Buffer.from(`${route.what} ${++n} `.repeat(4_000));

    it(`is kept for ${route.what} while the session stands`, async () => {
      const { cookie } = await person();
      const before = stored().length;
      expect(await upload(route.path, route.type, body(), cookie, async () => {})).toBe(201);
      expect(stored().length).toBeGreaterThan(before);
    }, 30_000);

    for (const ending of ENDINGS) {
      it(`writes nothing of ${route.what} when ${ending.how} halfway`, async () => {
        const { cookie, id } = await person();
        const before = stored();
        expect(await upload(route.path, route.type, body(), cookie, async () => expect((await ending.end(id)).status).toBe(200))).toBe(401);
        expect(stored()).toEqual(before);
      }, 30_000);
    }
  }
});
