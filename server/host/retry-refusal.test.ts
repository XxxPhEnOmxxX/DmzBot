import { expect, it } from "vitest";
import { retryRefusal } from "./retry-refusal.ts";

it("answers a missing thread with 404, an unreadable one with a 403 that names nothing, and lets the rest through", () => {
  expect(retryRefusal(undefined, false)).toEqual({ status: 404, error: "no such thread on that bot" });
  expect(retryRefusal(undefined, true)?.status).toBe(404);
  expect(retryRefusal({ title: "Secret invoices" }, true)).toMatchObject({ status: 403, error: expect.stringContaining("private to another person") });
  expect(retryRefusal({ title: "Secret invoices" }, true)?.error).not.toContain("Secret invoices");
  expect(retryRefusal({ title: "Shared" }, false)).toBeNull();
});
