// The line a write made by a GET leaves in the log names the route's words, never what identifies a thing.
import { afterEach, expect, it, vi } from "vitest";

import { enterRequest, noteWrite } from "./request-context.ts";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("never logs a public link's address, whatever letters it is made of", () => {
  vi.stubEnv("DMZ_GET_WRITES", "warn");
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const token of ["AbCdEfGhIjKlMnOpQrStUv", "abcdefghij-lmnopqrstuv"]) {
    enterRequest("GET", `/p/${token}/`);
    noteWrite("a file");
    expect(JSON.stringify(warned.mock.calls)).not.toContain(token);
  }
  expect(warned).toHaveBeenCalledWith("GET wrote: /p/:id/ -> a file");
});
