import { useMemo } from "react";
import type { Asker } from "@/lib/studio/config/find-setting";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useCan, useServerGrants } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { useShowsOperators } from "../../bot-access/OperatorsSection";
import { useCardWho } from "./card-hold";

/** Who looks for a setting of this bot, as its card sees them: the same object while nothing of it changes. */
export function useAsker(bot: Bot, apps: Asker["apps"]): Asker {
  const { edits, setsUp, talks } = useCardWho(bot), advanced = useAdvancedMode(), shared = !bot.defaultBot, operators = useShowsOperators(bot);
  const connects = useCan("connectors.manage") === true, networks = useCan("agents.network") === true, trusts = useServerGrants("bots.trust");
  return useMemo(() => {
    const holds = new Set([...(connects ? ["connectors.manage"] : []), ...(networks ? ["agents.network"] : []), ...(trusts ? ["bots.trust"] : [])]);
    return { edits, setsUp, talks, advanced, shared, operators, apps, can: (permission) => holds.has(permission) };
  }, [edits, setsUp, talks, advanced, shared, operators, apps, connects, networks, trusts]);
}
