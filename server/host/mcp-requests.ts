import { agentPermissionRefusal } from "./internal-turn-gate.ts";
import type { McpChangeRequest } from "../../shared/mcp-request.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { newId } from "../contracts.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";

/** The changes to a server itself; the others give access (routes/internal-mcp-release.ts). */
export type McpServerCardAction = Exclude<McpChangeRequest["action"], "release" | "release_address">;
export type McpChangeResult = NonNullable<McpChangeRequest["result"]>;
/** The bot's fields for an update. Security: held in memory only, never on the card, since they can carry secrets. */
export type McpUpdateFields = Record<string, unknown>;
/** `note`: the card's reason when it did not apply. `busy`: another change holds the config, so the card stays open. */
export type McpApplied = (McpChangeResult & { note?: string }) | { state: "busy" };
type RequestFrom = { botId: string; name: string; color: string };
type Decision = "card-shown" | "user-approved" | "user-denied";

const MCP_CARD_PROPOSED = "A card is now visible to the person. End this turn and wait for the decision.";
export const MCP_KEY_EXPIRED = "The key expired. Ask for it again with request_credential.";
const RESTARTED = "DmzBot restarted, so this request expired. Ask again if you still need it.";

/** The negative option is "Cancel": phones send deny only for Deny, Cancel, Dismiss or Skip. */
/** What the yes to `action` takes of who answers. */
const permissionFor = (action: McpChangeRequest["action"]) => (action === "release_address" ? "agents.network" : "connectors.manage");

const CARDS: Record<McpChangeRequest["action"], { title: ServerLineKey; option: string; denied: (name: string) => string }> = {
  enable: { title: "server.mcp.card.turnOn", option: "Turn on", denied: () => "The person kept it off. Don't add it again unless they ask." },
  update: { title: "server.mcp.card.change", option: "Change", denied: (name) => `The person kept ${name} as it was. Don't change it again unless they ask.` },
  classify: { title: "server.mcp.card.classify", option: "Change", denied: (name) => `The person kept how ${name}'s tool counts. Don't ask again unless they do.` },
  remove: { title: "server.mcp.card.remove", option: "Remove", denied: (name) => `The person kept ${name}. Don't remove it again unless they ask.` },
  release: { title: "server.mcp.card.release", option: "Release", denied: (name) => `The person did not release ${name}. Don't ask again unless they do.` },
  release_address: { title: "server.mcp.card.releaseAddress", option: "Release", denied: (name) => `The person did not open ${name}. Don't ask again unless they do.` },
};

const FRAMED: Record<McpChangeResult["state"], (text: string) => string> = {
  applied: (text) => `The person approved it. ${text}`,
  denied: (text) => text,
  expired: (text) => text,
  failed: (text) => `The person approved it, but it wasn't applied: ${text}`,
};

export function mcpDecisionText(request: McpChangeRequest): string {
  const result = request.result;
  return `DmzBot MCP server decision ${request.requestId}: ${result ? FRAMED[result.state](result.text) : "not answered yet."}`;
}

type CardLine = { id: string; card?: OptionCardData };

/** Who is answering, as of now. `manages`: holds connectors.manage. `network`: holds agents.network. `browser`: a person's
 * signed-in browser session, not a token. `person`: their id. */
export type McpCardAnswer = { botId: string; threadId: string; requestId: string; behavior: string; manages?: boolean; network?: boolean; browser?: boolean; person?: string };

export interface McpRequestOptions {
  store: {
    messagesFor(threadId: string): readonly CardLine[];
    appendMessage(threadId: string, message: { role: "bot"; kind: "options"; card: OptionCardData; from?: RequestFrom }): { id: string };
    patchMessage(threadId: string, messageId: string, patch: { card: OptionCardData }): unknown;
  };
  apply(request: McpChangeRequest, fields?: McpUpdateFields, person?: string): Promise<McpApplied>;
  /** Hands the decision to the turn parked on this card; false when none took it. */
  answer(threadId: string, messageId: string, text: string): boolean;
  decide(row: { threadId: string; requestId: string; botId: string; summary: string; decision: Decision }): void;
  language?(threadId: string): string | undefined;
  /** Whether turning the card's change on takes connectors.manage: it changes what the company's bots reach. */
  needsManager?(request: McpChangeRequest): boolean;
}

type Respond = { status: number; body: Record<string, unknown> };
type Settled = McpChangeResult & { note?: string };

export class McpRequestService {
  private readonly resolving = new Set<string>();
  private readonly held = new Map<string, McpUpdateFields>();
  private readonly options: McpRequestOptions;
  constructor(options: McpRequestOptions) { this.options = options; }

  /** An older open card about the same server is superseded, so only the newest proposal can be answered, and every
   * earlier card's held fields are freed, a Stop-closed one's included. `fields`: an update's. */
  propose(request: Omit<McpChangeRequest, "requestId" | "result" | "resumed">, subtitle: string, fields?: McpUpdateFields, from?: RequestFrom): { requestId: string; messageId: string; text: string } {
    const { store } = this.options;
    for (const line of store.messagesFor(request.threadId)) {
      const card = line.card, earlier = card?.mcpRequest;
      if (!card || !earlier || earlier.botId !== request.botId || earlier.name !== request.name) continue;
      this.held.delete(earlier.requestId);
      if (!card.answered && !card.dismissed && !card.expired) store.patchMessage(request.threadId, line.id, { card: { ...card, expired: true, options: [] } });
    }
    const requestId = newId();
    const kind = CARDS[request.action];
    const shown = redactSecretsInText(subtitle);
    const card: OptionCardData = {
      title: serverLine(this.language(request.threadId), kind.title, { name: request.name }), subtitle: shown,
      options: [kind.option, "Cancel"], requestId, tool: "mcp_server", fixedOptions: true, mcpRequest: { ...request, requestId },
    };
    if (fields) this.held.set(requestId, fields);
    const message = store.appendMessage(request.threadId, { role: "bot", kind: "options", ...(from ? { from } : {}), card });
    this.options.decide({ threadId: request.threadId, requestId, botId: request.botId, summary: `${card.title}\n${shown}`, decision: "card-shown" });
    return { requestId, messageId: message.id, text: MCP_CARD_PROPOSED };
  }

  /** A card that gives access and still waits, for the map: "closed" when there is nothing left to answer, null when the
   * yes of who `holds` these permissions would be refused. */
  waiting(threadId: string, requestId: string, holds: (permission: ReturnType<typeof permissionFor>) => boolean): McpChangeRequest | "closed" | null {
    const card = this.find(threadId, requestId)?.card, request = card?.mcpRequest;
    if (!card || !request || card.answered || card.dismissed || card.expired || request.result) return "closed";
    return holds(permissionFor(request.action)) ? request : null;
  }

  /** Null when no MCP card has this id. */
  async respond(args: McpCardAnswer): Promise<Respond | null> {
    const message = this.find(args.threadId, args.requestId);
    const card = message?.card, request = card?.mcpRequest;
    if (!message || !card || !request) return null;
    if (request.botId !== args.botId || request.threadId !== args.threadId) return { status: 403, body: { error: "This card belongs to another conversation." } };
    if (args.behavior !== "allow" && args.behavior !== "deny") return { status: 400, body: { error: `Answer with ${card.options.join(" or ")}.` } };
    const duplicate = Boolean(card.answered || card.dismissed || card.expired);
    // Security: whoever answers, not whoever asked or whose chat it is, holds the permission now. The card stays for them.
    if (args.behavior === "allow" && !duplicate) {
      // Lowering how a tool counts widens what the bot does without asking: it is giving too.
      const giving = request.action === "release" || request.action === "release_address" || request.action === "classify";
      const permission = permissionFor(request.action);
      const holds = request.action === "release_address" ? args.network : args.manages;
      if (holds !== true && (giving || this.options.needsManager?.(request))) return { status: 403, body: agentPermissionRefusal(permission) };
      // Giving access is a person's own act in the app, never a script's holding their token.
      if (giving && args.browser !== true) return { status: 403, body: agentPermissionRefusal(permission) };
    }
    let settled = request;
    if (!duplicate) {
      if (this.resolving.has(request.requestId)) return { status: 409, body: { error: "This change is already being applied." } };
      this.resolving.add(request.requestId);
      let result: Settled | "busy";
      try {
        result = await this.resultOf(args.threadId, request, args.behavior, args.person);
      } finally {
        this.resolving.delete(request.requestId);
      }
      if (result === "busy") return { status: 409, body: { error: "MCP servers are already being updated. Try again in a moment." } };
      settled = this.record(args.threadId, message.id, request, result, args.behavior);
      this.options.decide({ threadId: args.threadId, requestId: request.requestId, botId: request.botId, summary: `${card.title}\n${card.subtitle}`,
        decision: args.behavior === "allow" ? "user-approved" : "user-denied" });
    }
    if (settled.result && !settled.resumed) this.resume(args.threadId, message.id, (text) => this.options.answer(args.threadId, message.id, text));
    return { status: 200, body: { ok: true, outcome: settled.result?.state === "applied" ? "allowed-once" : "rejected", result: settled.result, alreadySettled: duplicate } };
  }

  /** Whether the card has a decision for the turn parked on it. An open Change card whose fields a restart lost expires
   * now, so the turn hears why instead of waiting on a card nothing can apply. */
  decided(threadId: string, messageId: string): boolean {
    const card = this.options.store.messagesFor(threadId).find((line) => line.id === messageId)?.card, request = card?.mcpRequest;
    if (!card || !request) return false;
    if (request.result) return true;
    if (card.answered || card.dismissed || card.expired || !this.lost(request)) return false;
    this.record(threadId, messageId, request, this.restarted(threadId), "allow");
    return true;
  }

  /** Hands the card's decision to a parked turn; true once that turn took it. A restart calls it again for a card
   * answered while no turn could take it. */
  resume(threadId: string, messageId: string, answer: (text: string) => boolean): boolean {
    const message = this.options.store.messagesFor(threadId).find((line) => line.id === messageId);
    const card = message?.card, request = card?.mcpRequest;
    if (!card || !request?.result || !answer(mcpDecisionText(request))) return false;
    if (!request.resumed) this.options.store.patchMessage(threadId, messageId, { card: { ...card, mcpRequest: { ...request, resumed: true } } });
    return true;
  }

  private async resultOf(threadId: string, request: McpChangeRequest, behavior: "allow" | "deny", person?: string): Promise<Settled | "busy"> {
    if (behavior === "deny") return { state: "denied", text: CARDS[request.action].denied(request.name) };
    if (this.lost(request)) return this.restarted(threadId);
    let applied: McpApplied;
    try {
      applied = await this.options.apply(request, this.held.get(request.requestId), person);
    } catch (error) {
      applied = { state: "failed", text: error instanceof Error ? error.message : String(error), note: serverLine(this.language(threadId), "server.mcp.card.failed") };
    }
    return applied.state === "busy" ? "busy" : applied;
  }

  private record(threadId: string, messageId: string, request: McpChangeRequest, result: Settled, behavior: "allow" | "deny"): McpChangeRequest {
    this.held.delete(request.requestId);
    const settled: McpChangeRequest = { ...request, result: { state: result.state, text: redactSecretsInText(result.text) } };
    const current = this.options.store.messagesFor(threadId).find((line) => line.id === messageId)?.card;
    if (current) {
      const closed = result.state === "applied" || result.state === "denied" ? { answered: behavior }
        : { expired: true, options: [], held: redactSecretsInText(result.note ?? result.text) };
      this.options.store.patchMessage(threadId, messageId, { card: { ...current, ...closed, mcpRequest: settled } });
    }
    return settled;
  }

  /** An update and a classification need fields from memory; a restart loses them. */
  private lost(request: McpChangeRequest): boolean {
    return (request.action === "update" || request.action === "classify") && !this.held.has(request.requestId);
  }

  private restarted(threadId: string): Settled {
    return { state: "expired", text: RESTARTED, note: serverLine(this.language(threadId), "server.mcp.card.restarted") };
  }

  private language(threadId: string): string | undefined {
    return this.options.language?.(threadId);
  }

  private find(threadId: string, requestId: string): CardLine | undefined {
    return this.options.store.messagesFor(threadId).find((line) => line.card?.requestId === requestId && line.card.mcpRequest);
  }
}
