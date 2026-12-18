// Real ComputerPanel + isolated fake-engine server, with only its cloud
// transport simulated. No Boat account or user's app data is contacted.
// Run: node --experimental-strip-types scripts/verify-cloud-preview.ts
import { launchVerificationServer, runControlDmz } from "./control-dmz.ts";
import { mountPreview, parkUntilSignal, type MountedPreview } from "./testing/preview-fixture.ts";

const fixture = await launchVerificationServer(undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
let ui: MountedPreview | undefined;
try {
  await runControlDmz(["new-bot", "--name", "Boat Preview Test", "--url", fixture.info.url], { env: fixture.auth!.env });
  ui = await mountPreview(fixture, {
    entry: "/scripts/testing/cloud-preview.tsx", route: "/__cloud-preview.html", title: "Isolated Boat Preview Test",
  });
  console.log(JSON.stringify({ ...fixture.info, previewUrl: ui.previewUrl }, null, 2));
  await parkUntilSignal();
} finally {
  await ui?.close();
  await fixture.close();
}
