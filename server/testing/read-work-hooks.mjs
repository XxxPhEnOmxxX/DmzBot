// Loaded with --import in fixtures when DMZ_TEST_READ_WORK is a file: each request the server under test answers adds a
// line {url, disk, sql} there, with how many times it touched each path and ran each query. Work done outside a request
// is not counted, and nothing of the server itself changes.
import { AsyncLocalStorage } from "node:async_hooks";
import fs, { appendFileSync as append } from "node:fs";
import { Server } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { StatementSync } from "node:sqlite";

const file = process.env.DMZ_TEST_READ_WORK;
if (file) {
  const work = new AsyncLocalStorage();
  const count = (kind, key) => {
    const now = work.getStore()?.[kind];
    if (now) now[key] = (now[key] ?? 0) + 1;
  };
  for (const name of ["existsSync", "lstatSync", "statSync", "readFileSync", "readdirSync", "realpathSync", "openSync"]) {
    const own = fs[name];
    fs[name] = Object.assign(function counted(path, ...rest) {
      count("disk", String(path));
      return own(path, ...rest);
    }, own);
  }
  syncBuiltinESMExports();
  for (const name of ["get", "all", "run", "iterate"]) {
    const own = StatementSync.prototype[name];
    StatementSync.prototype[name] = function counted(...values) {
      count("sql", this.sourceSQL.trim().replace(/\s+/g, " "));
      return Reflect.apply(own, this, values);
    };
  }
  const emit = Server.prototype.emit;
  Server.prototype.emit = function counted(event, ...args) {
    if (event !== "request") return Reflect.apply(emit, this, [event, ...args]);
    const mine = { url: args[0].url, disk: {}, sql: {} };
    args[1].once("finish", () => append(file, `${JSON.stringify(mine)}\n`));
    return work.run(mine, () => Reflect.apply(emit, this, [event, ...args]));
  };
}
