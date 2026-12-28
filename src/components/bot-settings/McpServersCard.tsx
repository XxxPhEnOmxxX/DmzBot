// Which of the MCP servers released here a bot has.
import { Plus } from "lucide-react";
import type { Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useBotResources } from "@/lib/resource-grants";
import { WithheldHint } from "../release/WithheldHint";
import { mcpServersForBot, mcpServersOfBot, mcpSwitch, useMcpServers } from "@/lib/mcp-servers";
import { Switch } from "../SettingsPrimitives";
import { ProposalStatus } from "./ProposalStatus";
import { usageLine, useBotCapabilities } from "./bot-capabilities";
import { ToolBudgetLine } from "./ToolBudgetLine";
import { useCan } from "@/lib/use-permission";
import { useStoreDispatch } from "@/state/store-select";

/**
 * Absent list = all enabled; the first flip writes an explicit list so servers added later never silently reach this
 * bot.
 */
export function McpServersCard({ bot, patch }: { bot: Bot; patch: (patch: { mcpServers: string[] | null }) => void }) {
  const dispatch = useStoreDispatch(), { draft } = useBotEditor();
  const { servers: all, error, refresh } = useMcpServers();
  const { answer: use } = useBotCapabilities(draft ? null : bot.id);
  const withheld = useBotResources(draft ? null : bot.id);
  const servers = all ? mcpServersOfBot(all, bot.id) : null;
  const mounted = new Set((servers ? mcpServersForBot(servers, bot.mcpServers, bot.id) : []).map((server) => server.name));
  const usesAll = bot.mcpServers == null;
  const notManaged = useCan("connectors.manage") === false;

  const toggle = (name: string) => {
    if (!servers || error) return;
    patch({ mcpServers: mcpSwitch(servers, bot.mcpServers, name) });
  };
  const openPlugins = () => {
    dispatch({ type: "toggleSettings", open: false });
    dispatch({ type: "togglePlugins", open: true, surface: "mcp" });
  };

  return (
    <div className="rounded-xl bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-[15px] font-medium text-ink">{t("connectors.tab.mcp")}</div>
          <div className="mt-0.5 text-[13px] text-ink-secondary">
            {t("botAccess.mcpDescription")}
          </div>
          <ProposalStatus bot={bot} kind="owner" />
        </div>
      </div>
      {error && notManaged && <p className="mt-3 text-[12px] text-ink-secondary">{t("botSettings.appsNotManaged")}</p>}
      {error && !notManaged && (
        <div role="alert" className="mt-3 text-[12px] text-danger">
          {t("botAccess.mcpRefreshError")} <button type="button" onClick={() => void refresh()} className="underline">{t("connectors.action.retry")}</button>
        </div>
      )}
      {servers === null ? !error && (
        <div className="mt-3 text-[12px] text-ink-secondary">{t("mcp.loading")}</div>
      ) : servers.length === 0 ? (
        <div className="mt-3 rounded-lg bg-inset px-3 py-2 text-[12px] text-ink-secondary">{t("botAccess.mcpEmpty")}</div>
      ) : (
        <div className="mt-3 divide-y divide-hairline/40 overflow-hidden rounded-lg border border-hairline/40">
          {servers.map((server) => {
            // A server the bot keeps for itself is its own, with nothing to release.
            const kept = server.bot !== bot.id && withheld("mcp", server.name);
            return (
            <div key={server.name} data-mcp-row={server.name} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className={cn("truncate font-mono text-[13px]", kept ? "text-ink-secondary" : "text-ink")}>{server.name}</div>
                {!server.enabled && <div className="text-[12px] text-ink-secondary">{t("botAccess.mcpDisabled")}</div>}
                {server.enabled && server.offFor?.includes(bot.id) && <div className="text-[12px] text-ink-secondary">{t("mcp.offFor", { bots: bot.name })}</div>}
                {typeof use === "object" && <div className="text-[12px] tabular-nums text-ink-tertiary">{usageLine(use.mcpCalls[server.name] ?? 0, use.since)}</div>}
              </div>
              {kept ? <span className="shrink-0 text-[12px] text-ink-secondary"><WithheldHint /></span> : <Switch
                checked={mounted.has(server.name)}
                disabled={!server.enabled || error}
                aria-label={t("botAccess.mcpAllow", { name: server.name })}
                onClick={() => toggle(server.name)}
                className="disabled:cursor-not-allowed"
              />}
            </div>
            );
          })}
        </div>
      )}
      <ToolBudgetLine botId={bot.id} busy={!!bot.busy} />
      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={openPlugins} className="flex items-center gap-1.5 rounded-lg bg-control px-3 py-2 text-[13px] text-ink hover:bg-raised-hover">
          <Plus size={14} /> {t("botAccess.mcpAdd")}
        </button>
        {!usesAll && servers && servers.length > 0 && (
          <button type="button" disabled={error} onClick={() => { if (!error) patch({ mcpServers: null }); }} className="rounded-lg px-2 py-2 text-[13px] text-ink-secondary hover:text-ink disabled:opacity-50">
            {t("botAccess.mcpUseAll")}
          </button>
        )}
      </div>
      {bot.busy && <p className="mt-2 text-[12px] text-ink-secondary">{t("botAccess.nextTurn")}</p>}
    </div>
  );
}
