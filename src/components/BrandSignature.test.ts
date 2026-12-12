import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BrandSignature } from "./BrandSignature";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

describe("the MegaDmz signature", () => {
  it("carries the main version for Marfim and the reverse one for Marinho, both the brand's own files, named once", () => {
    const html = renderToStaticMarkup(createElement(BrandSignature, { width: 160 }));
    const main = html.match(/data-brand-signature="main" src="([^"]+)"/)?.[1] ?? "";
    const reverse = html.match(/data-brand-signature="reverse" src="([^"]+)"/)?.[1] ?? "";
    expect(decodeURIComponent(main)).toContain("#102533");
    expect(decodeURIComponent(main)).not.toContain("#F8F8F3");
    expect(decodeURIComponent(reverse)).toContain("#F8F8F3");
    for (const version of [main, reverse]) expect(decodeURIComponent(version)).toContain("#008BD0");
    expect(html.match(/alt="MegaDmz"/g)).toHaveLength(1);
    expect(html).toContain('width="160"');
  });

  it("never draws narrower than the manual's 132px minimum", () => {
    expect(renderToStaticMarkup(createElement(BrandSignature, { width: 100 }))).toContain('width="132"');
  });

  it("shows the reverse version only in Marinho", () => {
    expect(css).toMatch(/\[data-brand-signature="reverse"\]\s*\{\s*display:\s*none;\s*\}/);
    expect(css).toMatch(/\[data-skin="midnight"\] \[data-brand-signature="main"\]\s*\{\s*display:\s*none;\s*\}/);
    expect(css).toMatch(/\[data-skin="midnight"\] \[data-brand-signature="reverse"\]\s*\{\s*display:\s*block;\s*\}/);
  });
});
