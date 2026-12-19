import { afterEach, expect, it, vi } from "vitest";

import { readSessionState } from "@/lib/session";
import { setTeamChats } from "./team-chats";

const session = (scopes: string[], openedThreads: string[]) => ({ kind: "session", id: "s1", label: "Ben's Mac", scopes, expiresAt: 9, team: { id: "team-acme", name: "Acme", role: "admin" }, openedThreads });
afterEach(() => { setTeamChats(null); vi.unstubAllGlobals(); });

it("a team session says which conversations its person opened", async () => {
  const answer = session(["admin", "client"], ["ben-1", "ben-2"]);
  const fetched = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 }));
  expect(await readSessionState(fetched as never)).toMatchObject({ kind: "session", team: { id: "team-acme" }, openedThreads: ["ben-1", "ben-2"] });
  const { openedThreads: _none, ...plain } = answer;
  expect(await readSessionState((async () => new Response(JSON.stringify({ ...plain, team: undefined }), { status: 200 })) as never)).not.toHaveProperty("openedThreads");
});
