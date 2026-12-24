import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { serverCommand } from "./server-launcher.ts";
import { threadPoolSize } from "./thread-pool.ts";

const box = { bytes: 16 * 1024 ** 3, cgroupLimit: null };
const launched = (value?: string) => serverCommand("/app", value === undefined ? {} : { UV_THREADPOOL_SIZE: value }, { exists: () => false, box });

describe("Node's thread pool", () => {
  it("is read as libuv reads it", () => {
    expect(threadPoolSize(undefined)).toBe(4);
    expect(threadPoolSize("16")).toBe(16);
    expect(threadPoolSize("8 threads")).toBe(8);
    for (const one of ["0", "", "many"]) expect(threadPoolSize(one)).toBe(1);
    for (const most of ["5000", "-1"]) expect(threadPoolSize(most)).toBe(1024);
  });

  it("has 16 threads in a server the launcher starts", () => {
    expect(launched()).toEqual({ args: [join("/app", "index.js")], env: { UV_THREADPOOL_SIZE: "16" } });
  });

  it("keeps the operator's size, smaller or larger", () => {
    for (const asked of ["2", "8", "64", "1024"]) expect(launched(asked).env.UV_THREADPOOL_SIZE).toBe(asked);
  });

  it("takes the default for what is not a size, and starts all the same", () => {
    for (const wrong of ["0", "", "-4", "many", "8.5", "5000"]) expect(launched(wrong).env.UV_THREADPOOL_SIZE).toBe("16");
  });
});
