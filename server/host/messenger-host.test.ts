import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { createMessengerHost, type MessengerHostDeps } from "./messenger-host.ts";

afterEach(() => { vi.restoreAllMocks(); });

it("stays shut over a messengers.db it cannot read, says why, leaves it as it is, and lets the server work", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), file = join(dataDir, "messengers.db"), gone: string[] = [];
  writeFileSync(file, "not a database");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const host = createMessengerHost({
    dataDir, store: { bot: () => null, bots: [] },
    identity: { people: { byKey: () => null }, messengers: { judgeWith() {}, botGone: (id: string) => { gone.push(id); return []; } }, serverName: () => "s" },
  } as unknown as MessengerHostDeps);
  expect(String(error.mock.calls[0]![0])).toMatch(/^messengers: not started\. .+/);
  host.start();
  host.turnSettled({ bot: { id: "b" }, threadId: "t", turnId: "x", stoppedByPerson: false, internal: false });
  host.botGone("b", "Bot");
  expect(gone, "a deleted bot still leaves its channels").toEqual(["b"]);
  const json = vi.fn();
  await host.routes({ path: "/api/me/messengers", json, res: {} } as never);
  expect(json).toHaveBeenCalledWith({}, 503, expect.objectContaining({ errorKey: "serverError.messengers.unavailable" }));
  await host.routes({ path: "/api/bots", json, res: {} } as never);
  expect(json).toHaveBeenCalledTimes(1);
  await host.stop();
  expect(readFileSync(file, "utf8")).toBe("not a database");
});
