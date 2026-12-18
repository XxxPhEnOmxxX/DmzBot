// Server mode has no phone secret submission, so the guards that refuse a delete, a change or a fresh start "while this is
// securely saving a credential" never fire: tasks, channel tasks, channel members and the channel itself all change freely.
// Written before the phone leaves the server, to pass before and after.
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, type VerificationServer } from "../scripts/control-dmz.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

let fixture: VerificationServer | undefined;
afterEach(async () => { await fixture?.close(); fixture = undefined; });

it("never answers 409 for a credential being saved when tasks, channels and their members change", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MODE: "hang" }, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  const api = async (method: string, path: string, body?: unknown) => {
    const result = await fixture!.api!(method, path, body);
    expect(result.status, `${method} ${path}: ${JSON.stringify(result.body).slice(0, 300)}`).toBeLessThan(300);
    expect(JSON.stringify(result.body)).not.toMatch(/saving a credential|savingCredential|credentialSavingFromPhone/);
    return result.body as any;
  };
  const one = (await runControlDmz(["new-bot", "--name", "Ana"], { env: fixture.auth!.env }) as any).bot;
  const two = (await runControlDmz(["new-bot", "--name", "Bia"], { env: fixture.auth!.env }) as any).bot;

  // The bot's tasks: create, change, start fresh, delete.
  const made = await api("POST", `/api/bots/${one.id}/tasks`, {});
  const task = (made.task ?? made.bot.tasks.at(-1)) as { threadId: string };
  
  await api("PATCH", `/api/bots/${one.id}/tasks/${task.threadId}`, { pinned: true });
  await api("POST", `/api/bots/${one.id}/start-fresh`, { threadId: task.threadId });
  await api("POST", `/api/bots/${one.id}/tasks/delete`, { threadIds: [task.threadId] });

  // The channel: a second task changed and deleted, members changed, then the channel deleted.
  const group = (await api("POST", "/api/groups", { memberIds: [one.id], name: "Front" })).group;
  const extra = await api("POST", `/api/groups/${group.id}/tasks`, {});
  const extraId = (extra.task ?? extra.group.tasks.at(-1)).threadId as string;
  await api("PATCH", `/api/groups/${group.id}/tasks/${extraId}`, { pinned: true });
  await api("DELETE", `/api/groups/${group.id}/tasks/${extraId}`);
  await api("PATCH", `/api/groups/${group.id}`, { memberIds: [one.id, two.id] });
  await api("PATCH", `/api/groups/${group.id}`, { memberIds: [two.id] });
  await api("DELETE", `/api/groups/${group.id}`);
}, hostTimeout(120_000));
