import assert from "node:assert/strict";
import test from "node:test";

import { appLink, launcherLink } from "../shared/app-link.mjs";
import { createAppLaunches } from "./app-launches.mjs";
import { chatLinkFrom, chatLinkFromCommandLine } from "./chat-link.mjs";

const ID = "la_AbCdEfGhIjKlMnOp";

test("an in-app app link is the page's; a launcher's is not a chat link at all", () => {
  assert.equal(chatLinkFrom("another://thread/t1?bot=b1"), null);
  assert.equal(chatLinkFrom(appLink(ID)), appLink(ID));
  assert.equal(chatLinkFrom(launcherLink(ID)), null);
  assert.equal(chatLinkFrom("dmzbot://app/notes"), null);
  assert.equal(chatLinkFrom("dmzbot://thread/t1?bot=b1"), "dmzbot://thread/t1?bot=b1");
  assert.equal(chatLinkFromCommandLine(["exe", launcherLink(ID)]), null);
});

function launches() {
  const timers = [];
  const queue = createAppLaunches({ later: (run) => { timers.push(run); } });
  return { queue, timers, tick: () => timers.splice(0).forEach((run) => run()) };
}

test("a launcher's link from open-url, a second launch or the first launch waits for the app, then opens its window", () => {
  const { queue, tick, timers } = launches();
  assert.equal(queue.fromArgs(["exe", launcherLink(ID)]), true);
  assert.equal(queue.fromUrl(appLink(ID)), false);
  assert.equal(queue.fromUrl(launcherLink(ID)), true);
  assert.deepEqual(queue.pending(), [ID]);
  let up = false;
  const opened = [];
  queue.attach((id) => { if (!up) return false; opened.push(id); return true; });
  assert.deepEqual(opened, []);
  assert.equal(timers.length, 1);
  tick();
  assert.equal(timers.length, 1);
  up = true;
  tick();
  assert.deepEqual(opened, [ID]);
  assert.deepEqual(queue.pending(), []);
  assert.equal(queue.fromArgs(["exe", "dmzbot://thread/t1?bot=b1"]), false);
  queue.fromUrl(launcherLink("la_0000000000000000"));
  assert.deepEqual(opened, [ID, "la_0000000000000000"]);
});
