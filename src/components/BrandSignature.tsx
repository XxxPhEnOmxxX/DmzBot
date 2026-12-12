import main from "../../build/brand/megadmz-assinatura-principal.svg";
import reverse from "../../build/brand/megadmz-assinatura-reversa.svg";
import { cn } from "@/lib/cn";

/** The brand manual's smallest horizontal signature on a screen. */
const MIN_WIDTH = 132;
const RATIO = 284 / 52.38;

/** The MegaDmz horizontal signature from the brand files: the main version in Marfim, the reverse one in Marinho. */
export function BrandSignature({ width, className }: { width: number; className?: string }) {
  const w = Math.max(MIN_WIDTH, Math.round(width));
  const h = Math.round(w / RATIO);
  return (
    <span className={cn("inline-flex shrink-0", className)} style={{ width: w, height: h }}>
      <img data-brand-signature="main" src={main} alt="MegaDmz" width={w} height={h} draggable={false} />
      <img data-brand-signature="reverse" src={reverse} alt="" aria-hidden="true" width={w} height={h} draggable={false} />
    </span>
  );
}
