import { useEffect, useMemo, useState } from "react";

import { botAppScope } from "@/lib/bot-app-access";
import { t } from "@/lib/i18n";
import { api, type Bot } from "@/state/store";
import type { ConnectorScope } from "../../../shared/connector-scopes";
import { EMAIL_SLUG, type EmailStatus } from "../../../shared/email";
import { preloadConnectedApps, type ConnectorInventory } from "@/lib/connected-apps";
import { companyAccounts, type ConnectorAccount } from "@/lib/connector-status";
import type { ToolkitCard } from "../ServiceIcon";
import { cardsBySlug, loadAppCards, onAppCatalog } from "@/lib/app-catalog-cache";

export { loadAppCards };

export interface BotApp {
  slug: string;
  label: string;
  blurb: string;
  card: Pick<ToolkitCard, "logo" | "domain" | "label">;
  scope: ConnectorScope | null;
  /** the app's connected accounts, when the inventory lists them */
  accounts?: ConnectorAccount[];
  /** those of them the company's bots can be limited to */
  company?: ConnectorAccount[];
  /** each person connects it with their own account */
  eachPersons?: true;
}

export interface BotApps {
  phase: "loading" | "ready" | "unknown";
  apps: BotApp[];
  connectedSlugs: string[];
  /** The apps each person connects for themselves, whether or not this one did. */
  personApps?: readonly string[];
}

/** Every app a bot nobody limited may use: what a first list of its apps has to name, to take none of them away. */
export const everyAppSlug = ({ connectedSlugs, personApps = [] }: Pick<BotApps, "connectedSlugs" | "personApps">): string[] =>
  [...new Set([...connectedSlugs, ...personApps])].sort((a, b) => a.localeCompare(b));

function slugLabel(slug: string): string {
  return slug.charAt(0).toUpperCase() + slug.slice(1).replace(/[_-]+/g, " ");
}

/** Email is connected natively, not through the Composio inventory, so it brings its own card. */
export function emailAppCard(): Pick<ToolkitCard, "logo" | "domain" | "label"> & { blurb: string } {
  return { logo: null, domain: null, label: t("email.title"), blurb: t("email.description") };
}

type AppAccess = Pick<Bot, "composio" | "connectorScopes" | "connectorTools">;

/** Where there is no bot: every app's access is off, so it lists none. */
export const NO_APP_ACCESS: AppAccess = { composio: false };

export function botAppsFrom(
  bot: AppAccess,
  inventory: ConnectorInventory | null,
  cards: ReadonlyMap<string, ToolkitCard>,
  email: EmailStatus | null = null,
): BotApps {
  if (!inventory) return { phase: "loading", apps: [], connectedSlugs: [] };
  if (!inventory.authoritative || inventory.refused) return { phase: "unknown", apps: [], connectedSlugs: [] };
  const connectedSlugs = Object.entries(inventory.services)
    .filter(([, status]) => status.connected)
    .map(([slug]) => slug);
  if (email?.state === "connected" && !connectedSlugs.includes(EMAIL_SLUG)) connectedSlugs.push(EMAIL_SLUG);
  connectedSlugs.sort((a, b) => a.localeCompare(b));
  const apps = connectedSlugs.map((slug) => {
    if (slug === EMAIL_SLUG && email?.state === "connected") {
      const { blurb, ...card } = emailAppCard();
      return { slug, label: card.label, blurb, card, scope: botAppScope(bot, slug) };
    }
    const card = cards.get(slug);
    const label = card?.label ?? slugLabel(slug);
    return {
      slug,
      label,
      blurb: card?.blurb ?? "",
      card: { logo: card?.logo ?? null, domain: card?.domain ?? null, label },
      scope: botAppScope(bot, slug),
      accounts: inventory.services[slug]?.accounts ?? [],
      company: companyAccounts(inventory.services[slug]),
      ...(inventory.services[slug]?.own ? { eachPersons: true as const } : {}),
    };
  });
  return { phase: "ready", apps, connectedSlugs, ...(inventory.personApps ? { personApps: inventory.personApps } : {}) };
}

/** The apps plus whether this lookup's inventory, app catalog and Email requests have answered (or failed); the values alone
 * can't tell pending from failed, and an inventory kept from an earlier lookup is not this lookup's answer. */
export interface BotAppsState extends BotApps {
  inventorySettled: boolean;
  cardsSettled: boolean;
  emailSettled: boolean;
  /** The person's own mail, which they are told of even where the company's apps are not theirs to see. */
  email: EmailStatus | null;
}

/** `load` false skips the requests until it turns true (the settings search loads apps only once someone searches). `again`
 * counts the times something may have changed them, as a turn may: each one asks the server afresh, over the ones shown. */
export function useBotApps(bot: AppAccess, load = true, again = 0): BotAppsState {
  const [inventory, setInventory] = useState<ConnectorInventory | null>(null);
  const [cards, setCards] = useState<ReadonlyMap<string, ToolkitCard>>(() => new Map());
  const [email, setEmail] = useState<EmailStatus | null>(null);
  const [inventorySettled, setInventorySettled] = useState(false);
  const [cardsSettled, setCardsSettled] = useState(false);
  const [emailSettled, setEmailSettled] = useState(false);

  useEffect(() => {
    if (!load) return;
    let cancelled = false;
    setInventorySettled(false);
    setCardsSettled(false);
    setEmailSettled(false);
    void preloadConnectedApps(again > 0, again > 0).then((result) => {
      if (cancelled) return;
      setInventory(result);
      setInventorySettled(true);
    });
    void loadAppCards().then((result) => {
      if (cancelled) return;
      setCards(result);
      setCardsSettled(true);
    });
    const stopCatalog = onAppCatalog((catalog) => setCards(cardsBySlug(catalog)));
    void api("/api/email")
      .then((result: EmailStatus) => { if (!cancelled) setEmail(result); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setEmailSettled(true); });
    return () => {
      cancelled = true;
      stopCatalog();
    };
  }, [load, again]);

  const apps = useMemo(() => botAppsFrom(bot, inventory, cards, email), [bot, inventory, cards, email]);
  return { ...apps, inventorySettled, cardsSettled, emailSettled, email };
}
