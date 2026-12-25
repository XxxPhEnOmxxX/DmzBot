// Deleting a bot or a room also deletes the data tables only it could reach (2026-12-22-08): every confirmation says so
// while the server does it, and none promises it while it does not.
import { afterEach, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";

import { archivedDeleteAllCopy, botConfirmCopy, roomDeleteCopy } from "./Sidebar";

afterEach(() => setLocale("en"));

const copies = (tables: boolean) => [
  botConfirmCopy("delete", "Willow", false, tables), botConfirmCopy("delete", "Willow", true, tables),
  archivedDeleteAllCopy(tables), roomDeleteCopy({ name: "Launch plan" }, tables), roomDeleteCopy({ name: "Ada", dm: true }, tables),
].map((copy) => copy.body);

describe("the delete confirmations", () => {
  it.each([["en", "Data tables"], ["pt-br", "tabelas de Dados"]] as const)("name the data tables in %s while the server deletes them", (locale, words) => {
    setLocale(locale);
    for (const body of copies(true)) expect(body).toContain(words);
    for (const body of copies(false)) expect(body).not.toContain(words);
    expect(botConfirmCopy("archive", "Willow", false, true).body).not.toContain(words);
  });
});
