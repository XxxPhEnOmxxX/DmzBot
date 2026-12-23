// The types of a flow as a page and a bot read them, from the registries alone.
import { type CatalogEntry, CHANNEL_LISTS, type ChannelCatalog, type ChannelListName, choiceLabelKey, entryHelpKey, entryLabelKey, FLOW_FORMAT, optionLabelKey } from "../../shared/event-channel.ts";
import type { ChannelEntry, ChannelLists } from "./registry/contract.ts";
import { channelLists } from "./registry/index.ts";

const described = (list: ChannelListName, { name, since, form, guide }: ChannelEntry): CatalogEntry => ({
  name, since, guide, label: entryLabelKey(list, name), help: entryHelpKey(list, name),
  form: form.map((field) => ({
    ...field, label: optionLabelKey(list, name, field.name),
    ...(field.choices ? { choiceLabels: Object.fromEntries(field.choices.map((choice) => [choice, choiceLabelKey(list, name, field.name, choice)])) } : {}),
  })),
});

export function channelCatalog(lists: ChannelLists = channelLists): ChannelCatalog {
  const all = CHANNEL_LISTS.map((list) => [list, (lists[list] as readonly ChannelEntry[]).map((entry) => described(list, entry))]);
  return { format: FLOW_FORMAT, lists: Object.fromEntries(all) as ChannelCatalog["lists"] };
}
