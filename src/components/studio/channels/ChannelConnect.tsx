import { useState } from "react";
import { t } from "@/lib/i18n";
import type { MessengerView } from "../../../../shared/messengers";
import { ConnectModal } from "./ConnectModal";
import { useChannels } from "./use-channels";

/** The way to connect one channel, offered to who manages it. */
export function ChannelConnect({ channel, changed, className }: { channel: MessengerView; changed: () => void; className: string }) {
  const [open, setOpen] = useState(false);
  if (!channel.manages) return null;
  return <div className={className}>
    <button type="button" className="ui-button ui-button-sm touch:min-h-11" onClick={() => setOpen(true)}>{t("studio.channels.connect")}</button>
    {open && <ConnectModal channel={channel} onClose={() => setOpen(false)} changed={changed} />}
  </div>;
}

/** Under the notice that a channel is out: the way there in either mode, since the simple map shows no channel. */
export function NoticeConnect({ id, className = "" }: { id: string; className?: string }) {
  const { list, again } = useChannels(), channel = list?.channels.find((one) => one.id === id);
  return channel ? <ChannelConnect channel={channel} changed={again} className={className} /> : null;
}
