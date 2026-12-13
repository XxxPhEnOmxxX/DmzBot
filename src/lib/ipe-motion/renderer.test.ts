import { expect, it, vi } from "vitest";
import { paintFrame } from "./renderer.ts";

it("clears old pixels, scales normalized transforms and skips invisible parts", () => {
  const ctx = { canvas: { width: 256, height: 256 }, setTransform: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn() };
  const layer = { id: "wing", texture: "wing.webp", matrix: [1,0,0,1,.25,0] as const, visible: true };
  const image = {} as ImageBitmap;
  paintFrame(ctx as unknown as CanvasRenderingContext2D, [layer, { ...layer, visible: false }], new Map([[layer.texture, image]]));
  expect(ctx.clearRect).toHaveBeenCalledWith(0,0,256,256);
  expect(ctx.setTransform).toHaveBeenCalledWith(1,0,0,1,64,0);
  expect(ctx.drawImage).toHaveBeenCalledExactlyOnceWith(image,0,0,256,256);
  expect(ctx.restore).toHaveBeenCalled();
});

it("fades an animated highlight without dimming the next layer", () => {
  const alpha: number[] = [];
  const ctx = {
    canvas: { width: 512, height: 512 }, globalAlpha: 1, setTransform: vi.fn(), clearRect: vi.fn(),
    save: vi.fn(), restore: vi.fn(), drawImage() { alpha.push(this.globalAlpha); },
  };
  const layer = { id: "reflection", texture: "glint.webp", matrix: [1,0,0,1,0,0] as const, visible: true };
  paintFrame(ctx as unknown as CanvasRenderingContext2D, [{ ...layer, opacity: .4 }, layer],
    new Map([[layer.texture, {} as ImageBitmap]]));
  expect(alpha).toEqual([.4, 1]);
});
