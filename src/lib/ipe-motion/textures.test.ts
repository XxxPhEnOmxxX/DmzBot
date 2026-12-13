import { expect, it, vi } from "vitest";
import { createTextureCache } from "./textures.ts";

it("shares pending decodes, releases only the last lease and closes a late image", async () => {
  const close = vi.fn();
  const decode = vi.fn(async () => ({ close }));
  const cache = createTextureCache(decode);
  const one = cache.acquire("owl"), two = cache.acquire("owl");
  expect(one.ready).toBe(two.ready);
  one.release();
  one.release();
  expect(cache.size()).toBe(1);
  two.release();
  expect(cache.size()).toBe(0);
  await two.ready;
  expect(close).toHaveBeenCalledTimes(1);
  expect(decode).toHaveBeenCalledTimes(1);
});

it("allows a new mount to decode after failure without stale release evicting it", async () => {
  const image = { close: vi.fn() };
  const cache = createTextureCache(vi.fn().mockRejectedValueOnce(new Error("bad")).mockResolvedValue(image));
  const old = cache.acquire("eye");
  await expect(old.ready).rejects.toThrow("bad");
  const fresh = cache.acquire("eye");
  old.release();
  await expect(fresh.ready).resolves.toBe(image);
  expect(cache.size()).toBe(1);
  fresh.release();
  expect(cache.size()).toBe(0);
});
