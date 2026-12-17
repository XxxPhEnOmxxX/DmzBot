import { roomMemoryHistory } from "@/lib/memory";
import { useCan } from "@/lib/use-permission";
import type { Bot, Group } from "@/state/store";
import { MemoryHistory } from "../bot-panel/MemoryHistory";

/** What each bot of the room learned in it, change by change. Undo and tidy-up are for who manages bots. */
export function RoomMemoryPage({ group, members }: { group: Group; members: Bot[] }) {
  const canChange = useCan("bots.manage") === true;
  return (
    <>
      {members.filter((bot) => bot.memoryEnabled !== false).map((bot) => (
        <MemoryHistory key={bot.id} base={roomMemoryHistory(group.id, bot.id)} botName={bot.name} label={bot.name} canChange={canChange} />
      ))}
    </>
  );
}
