import { describe, expect, it } from "vitest";

import { MAIL_KINDS, renderMail, type MailValues } from "./mail-templates.ts";

const values: MailValues = {
  name: "Ana",
  serverName: "Oficina",
  link: "https://dmz.example.test/convite#tok-123",
  code: "482913",
  other: "Bruno",
  days: 30,
  browser: "Firefox on Linux",
  place: "203.0.113.0",
  at: "2026-12-12 14:00 UTC",
  channel: "Vendas",
};
const linksOf = (mail: { text: string; html: string }) => [
  ...[...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!),
  ...[...mail.text.matchAll(/https?:\/\/\S+/g)].map((m) => m[0]),
];

describe("mail templates", () => {
  it("has the twelve messages of the spec and the three of the messengers", () => {
    expect(MAIL_KINDS).toHaveLength(15);
  });

  it.each(MAIL_KINDS)("writes %s in Portuguese and English, as text and HTML with the brand", (kind) => {
    const pt = renderMail(kind, "pt-br", values);
    const en = renderMail(kind, "en", values);
    expect(pt.subject).not.toBe(en.subject);
    expect(pt.text).not.toBe(en.text);
    for (const mail of [pt, en]) {
      expect(mail.subject).toContain("Oficina");
      expect(mail.subject).not.toMatch(/[\r\n]/);
      expect(mail.text).toContain("MegaDmz");
      expect(mail.html).toContain("MegaDmz");
      expect(`${mail.subject}${mail.text}${mail.html}`).not.toContain("undefined");
      for (const link of linksOf(mail)) expect(link).not.toContain(values.code);
    }
    // Other languages read the English one.
    expect(renderMail(kind, "de", values)).toEqual(en);
    expect(renderMail(kind, undefined, values)).toEqual(en);
    expect(renderMail(kind, "pt-BR", values)).toEqual(pt);
  });

  it("puts the code in the body of the code messages only, with no link there", () => {
    for (const kind of MAIL_KINDS) expect(renderMail(kind, "en", values).text.includes(values.code!)).toBe(kind === "code" || kind === "messenger-code");
    for (const kind of ["code", "messenger-code"] as const) expect(linksOf(renderMail(kind, "en", values))).toEqual([]);
  });

  it.each(["invite", "password-reset", "locked", "email-confirm", "new-device", "messenger-invite"] as const)("links %s", (kind) => {
    expect(linksOf(renderMail(kind, "en", values))).toContain(values.link);
  });

  it("sends an owner or admin no link to reset a password", () => {
    expect(linksOf(renderMail("admin-reset-notice", "en", values))).toEqual([]);
  });

  it("escapes every typed value in the HTML", () => {
    const hostile = { ...values, name: "<img src=x onerror=1>", serverName: 'A & "B"', other: "<script>1</script>", browser: "<b>", link: 'https://dmz.example.test/x#"><i>' };
    for (const kind of MAIL_KINDS) {
      const { html } = renderMail(kind, "en", hostile);
      expect(html).not.toMatch(/<img|<script|<b>|<i>/);
      expect(html).not.toContain('A & "B"');
    }
    expect(renderMail("invite", "en", hostile).html).toContain("A &amp; &quot;B&quot;");
  });
});
