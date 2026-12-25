import { useEffect, useRef, useState } from "react";

import type { ChannelDepartment, ChannelGroup, ChannelList, ChannelView } from "../../shared/event-channel-view";
import { useMinuteTick } from "@/lib/minute-tick";
import { api } from "@/state/store";

export interface ChannelsRead { channels: readonly ChannelView[]; departments: readonly ChannelDepartment[]; groups: readonly ChannelGroup[]; status: "loading" | "ready" | "failed"; reload: () => Promise<void> }

/** The entry channels this person sees, read when `shown` begins, each minute while it lasts, and on `reload`: no live frame
 * tells of an event. A read that fails keeps the ones there were. */
export function useEventChannels(shown: boolean): ChannelsRead {
  const [read, setRead] = useState<Pick<ChannelsRead, "channels" | "departments" | "groups" | "status">>({ channels: [], departments: [], groups: [], status: "loading" });
  const latest = useRef(0), minute = useMinuteTick();
  const reload = async () => {
    const mine = ++latest.current;
    const next = await api<ChannelList>("/api/event-channels").then(({ channels, departments, groups }) => ({ channels: channels ?? [], departments: departments ?? [], groups: groups ?? [], status: "ready" as const }), () => null);
    // An older answer never replaces a newer one, nor reaches a page that closed.
    if (mine === latest.current) setRead((had) => next ?? { ...had, status: "failed" });
  };
  useEffect(() => { if (shown) void reload(); }, [shown, minute]);
  useEffect(() => () => { latest.current = -1; }, []);
  return { ...read, reload };
}
