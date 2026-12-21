import { EventEmitter } from "node:events";
import { expect, it } from "vitest";

import { raiseListenFailure } from "./listen-failure.ts";

const taken = () => Object.assign(new Error("listen EADDRINUSE: address already in use 127.0.0.1:8799"), { code: "EADDRINUSE" });

it("raises a failed listen in a later turn of the event loop, never inside the server's own emit", () => {
  const server = new EventEmitter(), later: Array<() => void> = [], error = taken();
  raiseListenFailure(server, (work) => { later.push(work); });
  expect(() => server.emit("error", error)).not.toThrow();
  expect(later).toHaveLength(1);
  expect(later[0]).toThrow(error);
});

it("leaves the server's errors alone once it listens", () => {
  const server = new EventEmitter(), later: Array<() => void> = [], error = taken();
  raiseListenFailure(server, (work) => { later.push(work); });
  server.emit("listening");
  expect(() => server.emit("error", error)).toThrow(error);
  expect(later).toHaveLength(0);
});
