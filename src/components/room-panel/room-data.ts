import { useEffect, useState } from "react";

import { DATA_ROUTES, type RoomDataResponse } from "../../../shared/data-surface";
import { api, type Group } from "@/state/store";

/** Which of a room's bots have data, as the server answers this person; asked again when the room shows a new result.
 * Nothing is listed until it answers, and nothing when it fails. */
export function useRoomDataBots(group: Pick<Group, "id" | "messages">) {
  const results = group.messages.filter((message) => message.dataResult).length;
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ groupId: string; bots?: string[]; error?: string }>({ groupId: group.id });
  useEffect(() => {
    let current = true;
    api<RoomDataResponse>(DATA_ROUTES.room(group.id)).then(
      (body) => { if (current) setAnswer({ groupId: group.id, bots: Array.isArray(body?.bots) ? body.bots : [] }); },
      (cause) => { if (current) setAnswer({ groupId: group.id, error: cause instanceof Error ? cause.message : String(cause) }); },
    );
    return () => { current = false; };
  }, [group.id, results, attempt]);
  const mine = answer.groupId === group.id ? answer : undefined;
  return { bots: mine?.bots, error: mine?.error, retry: () => { setAnswer({ groupId: group.id }); setAttempt((n) => n + 1); } };
}
