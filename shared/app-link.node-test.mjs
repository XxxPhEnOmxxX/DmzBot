import assert from "node:assert/strict";
import test from "node:test";

import { appLink, appLinkFromCommandLine, launcherLink, parseAppLink, validAppId } from "./app-link.mjs";

const ID = "la_AbCdEfGhIjKlMnOp";

test("one parser for a saved app's link: the store's id shape, an optional slash, `?window=1` the only query", () => {
  assert.deepEqual(parseAppLink(appLink(ID)), { id: ID, window: false });
  assert.deepEqual(parseAppLink(launcherLink(ID)), { id: ID, window: true });
  assert.deepEqual(parseAppLink(` DmzBot://APP/${ID}/ `), { id: ID, window: false });
  assert.deepEqual(parseAppLink(`dmzbot://app/${ID}/?window=1`), { id: ID, window: true });
  for (const link of ["dmzbot://app/notes", "dmzbot://app/la_short", `dmzbot://app/${ID}x`, `dmzbot://app/${ID}?window=0`,
    `dmzbot://app/${ID}?window=1&x=2`, `dmzbot://app/${ID}#window=1`, `dmzbot://app/../${ID}`, `dmzbot://thread/${ID}`,
    `https://example.com/app/${ID}`, `dmzbot://app/${ID}`.padEnd(300, "/"), 7, null]) assert.equal(parseAppLink(link), null, String(link));
  assert.equal(parseAppLink(`another://app/${ID}`), null, "another app's scheme is not ours");
  assert.throws(() => appLink("../x"));
  assert.equal(validAppId(ID), true);
  assert.deepEqual(appLinkFromCommandLine(["/Applications/DmzBot.app", "--flag", launcherLink(ID)]), { id: ID, window: true });
  assert.equal(appLinkFromCommandLine(["exe"]), null);
});
