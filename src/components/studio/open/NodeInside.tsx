import type { StudioView } from "../../../../shared/studio";
import type { OpenPlace } from "@/lib/studio/config/open-tree";
import type { Family } from "@/lib/studio/config/open-nodes";
import type { ComponentType } from "react";
import { BotCard } from "../card/BotCard";
import { ChannelFamily } from "../channels/ChannelFamily";
import { ChannelNode } from "../channels/ChannelNode";
import type { NodeBody } from "../nodes/body";
import { CompanyOpen } from "../nodes/CompanyOpen";
import { UnitOpen } from "../nodes/UnitOpen";
import { STUDIO_ROOT } from "../../../../shared/studio";
import { FoldersNode } from "../nodes/FoldersNode";
import { LinksNode } from "../nodes/LinksNode";
import { MemoryNode } from "../nodes/MemoryNode";
import { RoutinesNode } from "../nodes/RoutinesNode";
import { PersonNodeOpen } from "../people/PersonNodeOpen";
import { SkillsNode } from "../nodes/SkillsNode";
import { ToolsNode } from "../nodes/ToolsNode";
import type { StudioConfig } from "./studio-config";

const NODES: Readonly<Record<Family, ComponentType<NodeBody>>> = { tools: ToolsNode, folders: FoldersNode, memory: MemoryNode, skills: SkillsNode, routines: RoutinesNode, links: LinksNode, channels: ChannelFamily };

/** What is inside of whatever is open: a bot's card or one of its families, a group, the company or a person. */
export function NodeInside({ place: { bot, what }, view, config, ...rest }: Omit<NodeBody, "bot"> & { place: OpenPlace; view: StudioView; config: StudioConfig }) {
  if (what === "card") return <BotCard node={bot} view={view} config={config} hold={rest.hold} />;
  if (what === "channel") return <ChannelNode node={bot} view={view} hold={rest.hold} reload={rest.reload} />;
  if (what === "unit") return bot === STUDIO_ROOT ? <CompanyOpen view={view} hold={rest.hold} reload={rest.reload} /> : <UnitOpen node={bot} view={view} hold={rest.hold} reload={rest.reload} />;
  if (what === "person") return <PersonNodeOpen node={bot} view={view} />;
  const Node = NODES[what];
  return <Node bot={bot} view={view} {...rest} />;
}
