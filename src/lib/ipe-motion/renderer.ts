import type { Pose } from "./types";

export function paintFrame(ctx: CanvasRenderingContext2D, pose: Pose, textures: ReadonlyMap<string, CanvasImageSource>) {
  const { width, height } = ctx.canvas;
  ctx.save();
  try {
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,width,height);
    for (const { visible, opacity = 1, matrix: [a,b,c,d,x,y], texture } of pose) {
      if (!visible) continue;
      const source = textures.get(texture);
      if (!source) throw new Error("Missing avatar texture");
      ctx.globalAlpha = opacity;
      ctx.setTransform(a,b,c,d,x*width,y*height);
      ctx.drawImage(source,0,0,width,height);
    }
  } finally {
    ctx.restore();
  }
}
