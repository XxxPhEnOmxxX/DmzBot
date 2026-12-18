import { expect, test } from "vitest";
import { retryRefusal } from "./retry-refusal.ts";

test("a thread that is not there is a 404, and one that is private to someone else is a 403 that names neither title nor owner", () => {
  expect(retryRefusal(undefined)).toEqual([404, { error: "no such thread on that bot" }]);
  const [status, body] = retryRefusal({ title: "Secret invoices" });
  expect(status).toBe(403);
  expect(body.error).toContain("private to another person");
  expect(body.error).not.toContain("Secret invoices");
});
