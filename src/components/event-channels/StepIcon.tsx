import { Antenna, Bell, Circle, CircleDot, Hourglass, ListTree, MessageSquare, Signpost, type LucideIcon } from "lucide-react";

import type { FlowIcon } from "../../../shared/event-channel";

const ICONS: Record<FlowIcon, LucideIcon> = { antenna: Antenna, "list-tree": ListTree, "message-square": MessageSquare, signpost: Signpost, "circle-dot": CircleDot, hourglass: Hourglass, bell: Bell };

/** A step's picture. A type this page does not know yet has a plain one. */
export function StepIcon({ icon }: { icon: FlowIcon | undefined }) {
  const Icon = (icon && ICONS[icon]) ?? Circle;
  return <Icon size={16} aria-hidden="true" />;
}
