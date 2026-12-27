import { describe, expect, it, vi } from "vitest";

import { userError, userErrorThrown } from "../user-errors.ts";
import { errorReply } from "./error-reply.ts";

const request = { method: "POST", path: "/api/bots/b_123/respond" };

describe("errorReply", () => {
  it("logs an error with no status of its own and answers a stable sentence", () => {
    const log = vi.fn();
    const reply = errorReply(new Error("SQLITE_ERROR: no such column: x in /home/me/.dmzbot/messages.db"), request, log);
    expect(reply).toEqual({ status: 500, body: userError("serverError.server.unexpected") });
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]![0]);
    expect(line).toContain("POST /api/bots/:id/:id");
    expect(line).toContain("no such column");
    expect(line).toMatch(/\n\s+at /);
  });

  it("keeps the request's secrets out of the log: the path is masked and held values are redacted", () => {
    const log = vi.fn();
    errorReply(new Error("call failed with Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345"), { method: "GET", path: "/p/secret-link-token" }, log);
    const line = String(log.mock.calls[0]![0]);
    expect(line).not.toContain("secret-link-token");
    expect(line).not.toContain("abcdefghijklmnopqrstuvwxyz012345");
  });

  it("also covers a thrown value that is not an Error", () => {
    const log = vi.fn();
    expect(errorReply("boom", request, log)).toEqual({ status: 500, body: userError("serverError.server.unexpected") });
    expect(String(log.mock.calls[0]![0])).toContain("boom");
  });

  it.each([400, 409, 503, 507])("passes a deliberate %i through as before, without logging", (status) => {
    const log = vi.fn();
    expect(errorReply(Object.assign(new Error("said on purpose"), { status }), request, log)).toEqual({ status, body: { error: "said on purpose" } });
    expect(log).not.toHaveBeenCalled();
  });

  it("keeps the code the app reads", () => {
    const thrown = Object.assign(new Error("outside"), { status: 403, code: "outside_workspace" });
    expect(errorReply(thrown, request, vi.fn()).body).toEqual({ error: "outside", code: "outside_workspace" });
    expect(errorReply(Object.assign(new Error("x"), { status: 400, code: "EACCES" }), request, vi.fn()).body).toEqual({ error: "x" });
  });

  it("keeps a sentence its thrower marked for the caller, still as a 500", () => {
    const log = vi.fn();
    const thrown = Object.assign(new Error("boat create failed: try again"), { expose: true });
    expect(errorReply(thrown, request, log)).toEqual({ status: 500, body: { error: "boat create failed: try again" } });
    expect(log).not.toHaveBeenCalled();
  });

  it("keeps a catalog sentence thrown without a status: it is worded for the person", () => {
    const reply = errorReply(userErrorThrown("serverError.routine.script"), request, vi.fn());
    expect(reply).toEqual({ status: 500, body: userError("serverError.routine.script") });
  });
});
