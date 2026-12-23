import type { ChannelConfirmation } from "../../../shared/event-channel-view";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { serverText } from "@/lib/event-channels";

interface ChannelConfirmProps {
  /** What the server says the change does; null when nothing is being asked. */
  asked: ChannelConfirmation | null;
  name: string;
  confirmLabel: string;
  danger?: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** The server's question before a change to a channel, in the words of the bot's card. */
export function ChannelConfirm({ asked, name, confirmLabel, danger, busy, onCancel, onConfirm }: ChannelConfirmProps) {
  const phrases = asked ? [...asked.says, ...asked.asks].flatMap((one) => serverText(one) ?? []) : [];
  return <ConfirmDialog open={asked !== null} title={(asked && serverText(asked.title)) || name} tone={danger ? "danger" : "neutral"} confirmLabel={confirmLabel} pending={busy} onCancel={onCancel} onConfirm={onConfirm}
    body={phrases.map((phrase, index) => <span key={index} className="mt-1 block break-words first:mt-0">{phrase}</span>)} />;
}
