import { expect, it } from "vitest";

import { mountPreview } from "./preview-fixture.ts";

it("opens each preview on a port the system picks, never on Vite's default, where a page left open would find it", async () => {
  const ports: number[] = [];
  for (let at = 0; at < 2; at++) {
    const preview = await mountPreview({ info: { url: "http://127.0.0.1:9" } }, { entry: "/src/main.tsx", route: "/__port.html", title: "port", logLevel: "silent" });
    ports.push(Number(new URL(preview.previewUrl).port));
    await preview.close();
  }
  // Vite counts up from 5173 when that one is taken.
  for (const port of ports) expect(port).toBeGreaterThan(10_000);
}, 60_000);
