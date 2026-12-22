import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { channelLists } from "./index.ts";

const pick = <T extends { name: string }>(list: readonly T[], name: string): T => {
  const found = list.find((entry) => entry.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
};
const headers = (all: Record<string, string>) => (name: string) => all[name.toLowerCase()];
const bytes = (text: string) => new TextEncoder().encode(text);

describe("the small lists", () => {
  it("read their own samples", () => {
    const kinds = channelLists.kinds.flatMap((kind) => [
      ...kind.samples.takes.filter(([raw, value]) => kind.parse(raw, kind.examples.valid) !== value).map(([raw]) => `${kind.name} ${String(raw)}`),
      ...kind.samples.refuses.filter((raw) => kind.parse(raw, kind.examples.valid) !== null).map((raw) => `${kind.name} took ${String(raw)}`),
    ]);
    expect(kinds).toEqual([]);
    expect(channelLists.read.flatMap((read) => read.samples.filter(([from, to]) => read.apply(from) !== to))).toEqual([]);
    for (const body of channelLists.body) {
      for (const [text, value] of body.samples.takes) expect(body.parse(text)).toEqual({ value });
      for (const text of body.samples.refuses) expect(body.parse(text)).toBeNull();
    }
    expect(channelLists.kinds.length * channelLists.read.length * channelLists.body.length).toBeGreaterThan(0);
  });

  it("compares dates as instants, UTC when they name no zone", () => {
    const date = pick(channelLists.kinds, "date");
    expect(date.parse("2026-12-22T09:00:00-03:00", {})).toBe(date.parse("2026-12-22T12:00:00", {}));
    expect(date.parse("2026-12-22", {})).toBe("2026-12-22T00:00:00.000Z");
    expect(date.parse("2026-02-30", {})).toBeNull();
  });

  it("keeps nobody's words on a subject", () => {
    expect(channelLists.kinds.filter((kind) => !kind.keepable).map((kind) => kind.name)).toEqual(["text"]);
  });

  it("makes a repeated form name a list, and no name a prototype", () => {
    const form = pick(channelLists.body, "form");
    expect(form.parse("a=1&a=2&b=x+y")).toEqual({ value: { a: ["1", "2"], b: "x y" } });
    const odd = form.parse("__proto__=x")!.value as object;
    expect(Object.hasOwn(odd, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });
});

describe("how a channel proves who calls", () => {
  const body = bytes("{\"a\": 1}"), now = 1_798_070_400_000;

  it("takes a secret from its header, with the prefix the flow says", () => {
    const auth = pick(channelLists.auth, "header-secret");
    const options = { header: "Authorization", prefix: "Bearer " };
    expect(auth.proves({ header: headers({ authorization: "Bearer s3cret" }), body, now }, "s3cret", options)).toBe(true);
    for (const value of ["s3cret", "Bearer other", "Bearer ", ""]) expect(auth.proves({ header: headers({ authorization: value }), body, now }, "s3cret", options)).toBe(false);
    expect(auth.proves({ header: headers({}), body, now }, "", options)).toBe(false);
  });

  it("takes a secret from the address only when the flow says so", () => {
    expect(pick(channelLists.auth, "path-secret").proves({ header: headers({}), pathSecret: "s3cret", body, now }, "s3cret", {})).toBe(true);
    expect(pick(channelLists.auth, "path-secret").proves({ header: headers({}), body, now }, "s3cret", {})).toBe(false);
    expect(pick(channelLists.auth, "header-secret").proves({ header: headers({}), pathSecret: "s3cret", body, now }, "s3cret", {})).toBe(false);
  });

  it("checks a signature over the bytes that came", () => {
    const auth = pick(channelLists.auth, "hmac-sha256");
    const sign = (encoding: "hex" | "base64") => createHmac("sha256", "s3cret").update(body).digest(encoding);
    const options = { header: "x-signature", prefix: "sha256=" };
    expect(auth.proves({ header: headers({ "x-signature": `sha256=${sign("hex")}` }), body, now }, "s3cret", options)).toBe(true);
    expect(auth.proves({ header: headers({ "x-signature": sign("base64") }), body, now }, "s3cret", { header: "x-signature", encoding: "base64" })).toBe(true);
    expect(auth.proves({ header: headers({ "x-signature": `sha256=${sign("hex")}` }), body: bytes("{\"a\":1}"), now }, "s3cret", options)).toBe(false);
    for (const value of [sign("hex"), "sha256=", "sha256=zz"]) expect(auth.proves({ header: headers({ "x-signature": value }), body, now }, "s3cret", options)).toBe(false);
    expect(auth.proves({ header: headers({ "x-signature": `sha256=${createHmac("sha256", "").update(body).digest("hex")}` }), body, now }, "", options)).toBe(false);
  });
});

describe("a signature with its time", () => {
  const body = bytes("payload"), at = 1_798_070_400, now = at * 1_000;
  const auth = () => pick(channelLists.auth, "hmac-timestamp");
  const sign = (text: string) => createHmac("sha256", "s3cret").update(text).digest("hex");
  const proves = (signature: string, options: object, time = String(at), when = now) =>
    auth().proves({ header: headers({ "x-sig": signature, "x-time": time }), body, now: when }, "s3cret", { header: "x-sig", timestampHeader: "x-time", ...options });

  it("covers the time, the separator and the version the flow says", () => {
    expect(proves(sign(`${at}.payload`), {})).toBe(true);
    expect(proves(`v0=${sign(`v0:${at}:payload`)}`, { prefix: "v0=", separator: "colon", version: "v0" })).toBe(true);
    for (const text of ["payload", `${at}payload`, `${at}:payload`, `v0.${at}.payload`]) expect(proves(sign(text), {})).toBe(false);
    expect(proves(sign(`${at + 1}.payload`), {})).toBe(false);
  });

  it("is refused once it is old, or from too far ahead, or with no time", () => {
    const good = sign(`${at}.payload`);
    expect(proves(good, {}, String(at), now + 300_000)).toBe(true);
    for (const when of [now + 301_000, now - 301_000]) expect(proves(good, {}, String(at), when)).toBe(false);
    expect(proves(good, { toleranceSeconds: 30 }, String(at), now + 31_000)).toBe(false);
    for (const time of ["", "soon", "-1"]) expect(proves(sign(`${time}.payload`), {}, time)).toBe(false);
  });
});

describe("how a channel answers a check of its address", () => {
  const ask = (query: string, more: object = {}) => ({ method: "GET", query: new URLSearchParams(query), body: undefined, proven: false, ...more });

  it("echoes a query value once the secret or the token held", () => {
    const verify = pick(channelLists.verify, "query-echo");
    const options = { param: "challenge", tokenParam: "token" };
    expect(verify.answer(ask("challenge=abc-1&token=t0k", { token: "t0k" }), options)).toEqual({ echo: "abc-1" });
    expect(verify.answer(ask("challenge=abc-1", { proven: true }), options)).toEqual({ echo: "abc-1" });
    for (const request of [ask("challenge=abc-1"), ask("challenge=abc-1&token=no", { token: "t0k" }), ask("challenge=abc-1&token="), ask("challenge=abc-1&token=", { token: "" })]) {
      expect(verify.answer(request, options)).toEqual({ refused: true });
    }
    expect(verify.answer(ask("other=1", { proven: true }), options)).toBeNull();
    expect(verify.answer(ask("challenge=abc", { proven: true, method: "POST" }), options)).toBeNull();
  });

  it("echoes only a short plain value", () => {
    const verify = pick(channelLists.verify, "query-echo");
    for (const value of ["<b>x</b>", "a b", "x".repeat(257), ""]) {
      expect(verify.answer(ask(`challenge=${encodeURIComponent(value)}`, { proven: true }), { param: "challenge" })).toEqual({ refused: true });
    }
  });

  it("echoes a body value only for the body that marks a check", () => {
    const verify = pick(channelLists.verify, "body-echo");
    const options = { field: "challenge", when: { field: "type", equals: "url_verification" } };
    const post = (body: unknown, proven = true) => ({ method: "POST", query: new URLSearchParams(), body, proven });
    expect(verify.answer(post({ type: "url_verification", challenge: "abc" }), options)).toEqual({ echo: "abc" });
    expect(verify.answer(post({ type: "url_verification", challenge: "abc" }, false), options)).toEqual({ refused: true });
    expect(verify.answer(post({ type: "event", challenge: "abc" }), options)).toBeNull();
    expect(pick(channelLists.verify, "none").answer(post({ type: "url_verification", challenge: "abc" }), {})).toBeNull();
  });
});
