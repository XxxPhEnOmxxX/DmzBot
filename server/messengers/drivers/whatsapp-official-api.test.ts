import { randomBytes } from "node:crypto";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSafeFetch, type SafeFetch } from "../../safe-fetch.ts";
import { createFakeWhatsAppOfficial, type FakeWhatsAppOfficial } from "../testing/fake-whatsapp-official.ts";
import { createWhatsAppOfficialApi, WhatsAppCallError } from "./whatsapp-official-api.ts";

const TOKEN = `EAA${randomBytes(20).toString("hex")}`;
const servers: Server[] = [];
let fake: FakeWhatsAppOfficial, closing: AbortController;
beforeEach(() => {
  fake = createFakeWhatsAppOfficial({ token: TOKEN, appSecret: "a-key" });
  fake.account("1");
  fake.number("2", { account: "1" });
  closing = new AbortController();
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); })));
});

const api = (fetch: SafeFetch = fake.fetch, token = TOKEN) => createWhatsAppOfficialApi({ token, fetch, signal: closing.signal });
/** The server's own client, with a listener here in place of the service: its network errors are real ones. */
async function real(answer: RequestListener | null): Promise<SafeFetch> {
  const server = createServer(answer ?? (() => {}));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  if (answer) servers.push(server); else await new Promise((resolve) => server.close(resolve));
  const fetch = createSafeFetch({ resolve: async (host) => (host === "graph.test" ? [{ address: "127.0.0.1", family: 4 }] : []), isBlocked: (address) => address !== "127.0.0.1" });
  return (input, init) => fetch(String(input).replace("https://graph.facebook.com", `http://graph.test:${port}`), init);
}
const said = async (fetch: SafeFetch, timeoutMs?: number) => { const answer = await api(fetch).call("POST", "2/messages", {}, timeoutMs === undefined ? {} : { timeoutMs }); return answer.ok ? "ok" : answer.code; };

describe("a call", () => {
  it("answers with what was said, and carries the token in no address", async () => {
    expect(await api().call("GET", "2", { fields: "status" })).toEqual({ ok: true, result: { id: "2", status: "CONNECTED" } });
    expect(fake.calls).toEqual([{ method: "GET", path: "2", query: { fields: "status" }, body: null }]);
    await api().call("POST", "2/register", { messaging_product: "whatsapp", pin: "212834" });
    expect(fake.calls[1]).toEqual({ method: "POST", path: "2/register", query: {}, body: { messaging_product: "whatsapp", pin: "212834" } });
    fake.check();
  });

  it("sends no body where there is none to send: an empty one means another thing", async () => {
    await api().call("POST", "1/subscribed_apps");
    expect(fake.calls[0]!.body).toBeNull();
  });

  it("says by its code why it was refused, without what the service wrote", async () => {
    fake.refuses("GET 2", { code: 131047 }, { status: 500, code: 2 });
    const answer = await api().call("GET", "2");
    expect(answer).toEqual({ ok: false, code: 131047, status: 400 });
    expect(inspect(answer)).not.toContain(TOKEN);
    expect(await api().call("GET", "2")).toEqual({ ok: false, code: 2, status: 500 });
  });

  it("tells what never left from what may have arrived", async () => {
    expect(await said(await real(null)), "nobody listens").toBe("not-sent");
    expect(await said(createSafeFetch({ resolve: async () => [] })), "no such name").toBe("not-sent");
    expect(await said(await real((req) => { req.on("data", () => req.socket.destroy()); })), "cut once it arrived").toBe("in-doubt");
    expect(await said(await real(() => {}), 80), "past its time").toBe("in-doubt");
    expect(await said(await real((_req, res) => res.end("<html>"))), "not the service").toBe("in-doubt");
    expect(await said(await real((_req, res) => { res.writeHead(502); res.end("<html>"); })), "a gateway").toBe("in-doubt");
    expect(await said(await real((_req, res) => { res.writeHead(302, { location: "/elsewhere" }); res.end(); })), "sent elsewhere").toBe("in-doubt");
    expect(await said(await real((_req, res) => { const part = "x".repeat(1024 * 1024); const more = () => { while (!res.destroyed && res.write(part)); }; res.on("drain", more); more(); })), "without end").toBe("in-doubt");
  });

  it("follows nobody elsewhere with the token", async () => {
    const seen: string[] = [];
    const fetch = await real((req, res) => { seen.push(req.url!); res.writeHead(307, { location: "/taken" }); res.end(); });
    await said(fetch);
    expect(seen).toEqual(["/v27.0/2/messages"]);
  });

  it("asks for nothing by a path that leads elsewhere, nor once it is closing", async () => {
    for (const path of ["../2", "2/../3", "2?x=1", "2#a", "//evil.test/2", "", "2//x", "2/%2e%2e"]) await expect(api().call("GET", path), path).rejects.toBeInstanceOf(WhatsAppCallError);
    closing.abort();
    expect(await api().call("GET", "2")).toEqual({ ok: false, code: "not-sent" });
    expect(fake.calls).toEqual([]);
  });

  it("reads a list to its end, by its own address each time, and one that never ends no further than it may", async () => {
    fake = createFakeWhatsAppOfficial({ token: TOKEN, appSecret: "a-key", page: 2 });
    fake.account("1");
    for (const id of ["2", "3", "4", "5", "6"]) fake.number(id, { account: "1" });
    expect(await api().list("1/phone_numbers", { fields: "id" })).toEqual({ ok: true, result: ["2", "3", "4", "5", "6"].map((id) => ({ id })) });
    fake.check();
    const endless: SafeFetch = async () => new Response(JSON.stringify({ data: [{ id: "x" }], paging: { cursors: { after: "same" }, next: "https://graph.facebook.com/" } }));
    expect((await api(endless).list("1/phone_numbers", {})).ok).toBe(false);
  });
});

it("an error of a call has its method and a code, and nothing else", () => {
  const error = new WhatsAppCallError("GET", 190);
  expect(error.message).toBe("The service did not do GET: 190");
  expect(Object.keys(error).sort()).toEqual(["code", "method", "name"]);
});

describe("a file of ours", () => {
  const file = { kind: "document" as const, name: 'a "b"\r\nx: y.txt', mime: "text/plain", bytes: 3, async *read() { yield Buffer.from("abc"); } };
  it("goes as a form, by a name that cannot say more than a name", async () => {
    fake.account("1");
    fake.number("2", { account: "1" });
    expect(await api().upload("2/media", file)).toEqual({ ok: true, result: { id: "9000" } });
    expect(fake.uploads.get("9000")).toMatchObject({ type: "text/plain", bytes: 3 });
    let sent = "";
    await api(async (_input, init) => { for await (const part of init!.stream!.read()) sent += Buffer.from(part).toString(); return new Response("{}"); }).upload("2/media", file);
    expect(sent).toContain('filename="a %22b%22%0D%0Ax: y.txt"\r\n');
    expect(sent).not.toContain(TOKEN);
  });

  it("that did not get there is said by a code alone", async () => {
    for (const [failure, code] of [["refused", "not-sent"], ["cut", "in-doubt"]] as const) {
      fake.fail(failure);
      expect(await api().upload("2/media", file)).toEqual({ ok: false, code });
    }
    await expect(api().upload("../media", file)).rejects.toThrow("bad-path");
  });
});
