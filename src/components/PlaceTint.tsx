import { useState } from "react";
import { bannerSrc, type BannerSummary } from "@/lib/place-banner";
import { useStoreSelector } from "@/state/store-select";

/** What the top of the sidebar shows: the workspace's banner picture (kept on its own server), or nothing as it always
 * was. A picture that won't load gives way, and with reduced transparency it is never shown (styles.css .place-banner). */
export function PlaceTop({ banner }: { banner: BannerSummary | null | undefined }) {
  const src = bannerSrc(banner);
  const [broken, setBroken] = useState<string | null>(null);
  const picture = src && src !== broken ? src : null;
  return picture ? <div aria-hidden="true" data-place-banner className="place-banner pointer-events-none absolute inset-x-0 top-0">
    <img src={picture} alt="" draggable={false} onError={() => setBroken(picture)} />
  </div> : null;
}

/** The sidebar's own: this page's banner from its server's settings. */
export function PlaceTint() {
  const banner = useStoreSelector((state) => state.config?.workspaceBanner);
  return <PlaceTop banner={banner} />;
}
