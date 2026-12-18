// A recording bot's steps in the server's Chrome: the same step lines, pictures and sentence as the agent-browser path
// (server/browser-steps.ts), kept in the same evidence store, so listing, retention, deleting with the conversation and
// the tar export serve both. What differs is how a page is read: only through CDP commands policy.ts allows (an isolated
// world's evaluation, DOM quads, Page.captureScreenshot), never the Runtime or Console domains.
import { unlinkSync, writeFileSync } from "node:fs";

import { scrubHeldSecrets } from "../../shared/redact.ts";
import { BrowserEvidence, type StepRecord } from "../browser-evidence.ts";
import {
  CODE_LATCH_MS, FRAME_SCRIPT, GEOMETRY_SCRIPT, JPEG_QUALITY, RefIndex, SECRET_TARGET, clean, labelFocus, markerFor, pageKey, parseGeometry, stepLabel,
  type Box, type Geometry, type StepContext,
} from "../browser-steps.ts";
import { sanitizeUrl } from "../browser-tool-shape.ts";
import { sanitizePageText } from "../browser-page-health.ts";
import type { HealthReport } from "./cdp/health.ts";
import { valueInWorld } from "./cdp/evaluate.ts";
import type { CdpPage } from "./cdp/page.ts";
import { resolveElement } from "./cdp/selectors.ts";
import type { ToolContext } from "./dispatch.ts";
import { withParts, type ToolResult } from "./shape.ts";
import type { Tab } from "./tabs.ts";
import type { ToolCall } from "./tools.ts";

/** Each read of a page may take this long: a busy page costs the step its geometry, not the bot its answer. */
const READ_MS = 1_000;
const FRAME_WAIT_MS = 400;
const CAPTURE_MS = 12_000;

interface Kind { kind: string; args: Record<string, unknown> }

const NEW_PAGE = new Set(["open", "tab_new", "tab_switch", "tab_close", "close", "back", "forward", "reload"]);

/** The agent-browser name and arguments of the call, or null for a tool that records no step (as before). */
export function stepKind(call: ToolCall): Kind | null {
  const input = call.input as Record<string, unknown>;
  const target = typeof input.ref === "string" ? input.ref : typeof input.selector === "string" ? input.selector : undefined;
  const base = target ? { selector: target } : {};
  switch (call.name) {
    case "agent_browser_open": return { kind: "open", args: { url: input.url } };
    case "agent_browser_navigate": return typeof input.url === "string" ? { kind: "open", args: { url: input.url } } : typeof input.action === "string" ? { kind: input.action, args: {} } : null;
    case "agent_browser_click": return { kind: "click", args: base };
    case "agent_browser_fill": return { kind: "fill", args: { ...base, text: input.text } };
    case "agent_browser_type": return { kind: "type", args: { ...base, text: input.text } };
    case "agent_browser_press": return { kind: "press", args: { key: input.key } };
    case "agent_browser_select": return { kind: "select", args: { ...base, values: input.values } };
    case "agent_browser_check": return { kind: input.checked === false ? "uncheck" : "check", args: base };
    case "agent_browser_scroll": {
      const dx = typeof input.dx === "number" ? input.dx : 0;
      const dy = typeof input.dy === "number" ? input.dy : dx === 0 ? 600 : 0;
      return { kind: "scroll", args: { ...base, direction: dy !== 0 ? (dy > 0 ? "down" : "up") : dx > 0 ? "right" : "left", amount: Math.abs(dy !== 0 ? dy : dx) } };
    }
    case "agent_browser_tabs":
      return input.action === "new" ? { kind: "tab_new", args: { url: input.url } }
        : input.action === "switch" ? { kind: "tab_switch", args: { tab: input.tab } }
        : input.action === "close" ? { kind: "tab_close", args: { tab: input.tab } } : null;
    case "agent_browser_eval": return { kind: "eval", args: {} };
    case "agent_browser_close": return input.tab === undefined ? { kind: "close", args: {} } : { kind: "tab_close", args: { tab: input.tab } };
    default: return null;
  }
}

async function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work.catch(() => null), new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); timer.unref?.(); })]);
  } finally { clearTimeout(timer); }
}

const textsOf = (result: ToolResult): string[] => result.content.flatMap((part) => part.type === "text" && typeof part.text === "string" ? [part.text] : []);

/** The element's box in the viewport's CSS pixels: DOM quads, which the policy allows, offset by its frame's place. */
async function boxOf(page: CdpPage, target: { ref?: string; selector?: string }): Promise<Box | null> {
  const handle = await resolveElement(page.frames, page.refs, target);
  const { quads } = await handle.session.send<{ quads?: number[][] }>("DOM.getContentQuads", { backendNodeId: handle.backendNodeId }, { readOnly: true });
  const quad = quads?.[0];
  if (!quad || quad.length < 8) return null;
  const offset = await page.frames.localRootOffset(handle.session);
  const xs = [quad[0]!, quad[2]!, quad[4]!, quad[6]!], ys = [quad[1]!, quad[3]!, quad[5]!, quad[7]!];
  const left = Math.min(...xs) + offset.x, top = Math.min(...ys) + offset.y;
  return { x: left, y: top, w: Math.max(...xs) + offset.x - left, h: Math.max(...ys) + offset.y - top };
}

const geometryOf = async (page: CdpPage): Promise<Geometry | null> =>
  parseGeometry(await within(READ_MS, valueInWorld<unknown>(page.frames, page.frames.mainFrameId, GEOMETRY_SCRIPT)));

interface Before { geometry: Geometry | null; box: Box | null; target: { selector: string; role?: string; name?: string; inFrame: boolean } | null }

interface ProfileSteps { refs: RefIndex; codeUntil: number; codeUrl: string | null; secretPage: string | null }

export interface StepWork {
  run(): Promise<ToolResult>;
  /** What a thrown driver error says to the bot, or null for one that is not a tool failure (a lost call, a person's hold). */
  failure(error: unknown): ToolResult | null;
  /** The page report the call's health line was made from, if it was read. */
  reported(): HealthReport | null;
}

export class ServerSteps {
  readonly evidence: BrowserEvidence;
  readonly #now: () => number;
  readonly #profiles = new Map<string, ProfileSteps>();

  constructor(options: { evidence: BrowserEvidence; now?: () => number }) {
    this.evidence = options.evidence;
    this.#now = options.now ?? Date.now;
  }

  #profile(key: string): ProfileSteps {
    let state = this.#profiles.get(key);
    if (!state) this.#profiles.set(key, state = { refs: new RefIndex(), codeUntil: 0, codeUrl: null, secretPage: null });
    return state;
  }

  forget(key: string): void { this.#profiles.delete(key); }

  async around(key: string, ctx: StepContext | undefined, call: ToolCall, context: ToolContext, work: StepWork): Promise<{ result: ToolResult; failed: boolean }> {
    if (!ctx?.record) return { result: await work.run(), failed: false };
    const profile = this.#profile(key);
    const wanted = stepKind(call);
    const input = call.input as { tab?: string };
    const tab = input.tab && input.tab !== "new" ? context.tabs.get(input.tab) ?? null : context.active();
    const before = wanted ? await this.#before(tab, call, wanted, profile, context) : null;
    const started = this.#now();
    let result: ToolResult;
    let failed = false;
    try { result = await work.run(); }
    catch (error) {
      const failure = work.failure(error);
      if (!failure) throw error;
      result = failure;
      failed = true;
    }
    const engineMs = this.#now() - started;
    if (!failed && !result.isError) {
      if (NEW_PAGE.has(wanted?.kind ?? "") || (call.name === "agent_browser_click" && (call.input as { newTab?: boolean }).newTab === true)) profile.refs.clear();
      if (call.name === "agent_browser_snapshot" || call.name === "agent_browser_open") profile.refs.replace(textsOf(result));
    }
    if (!wanted) return { result, failed };
    const step = await this.#write(ctx, profile, wanted, before, context, tab, { ok: !failed && !result.isError, engineMs, health: work.reported() }).catch(() => null);
    return { result: step ? withParts(result, `Recorded as step ${step}.`) : result, failed };
  }

  async #before(tab: Tab | null, call: ToolCall, wanted: Kind, profile: ProfileSteps, context: ToolContext): Promise<Before | null> {
    if (!tab || tab.page.closed || tab.page.dialogs.pending || context.control.owner !== null) return null;
    try {
      const geometry = await geometryOf(tab.page);
      const selector = typeof wanted.args.selector === "string" ? wanted.args.selector : "";
      if (!selector) {
        return { geometry, box: wanted.kind === "press" && geometry?.focus && !geometry.focus.frame ? geometry.focus.rect : null, target: null };
      }
      const ref = profile.refs.get(selector);
      const target = { selector: sanitizePageText(selector, 200), ...(ref ? { role: ref.role, name: sanitizePageText(ref.name, 120) } : {}), inFrame: ref?.inFrame ?? false };
      const asked = (call.input as { ref?: string }).ref;
      const box = await within(READ_MS, boxOf(tab.page, asked !== undefined ? { ref: asked } : { selector }));
      return { geometry, box, target };
    } catch { return null; }
  }

  async #write(ctx: StepContext, profile: ProfileSteps, wanted: Kind, before: Before | null, context: ToolContext, was: Tab | null, facts: { ok: boolean; engineMs: number; health: HealthReport | null }): Promise<number | null> {
    if (!this.evidence.accepts(ctx.threadId)) return null;
    const tab = wanted.kind === "close" ? null : was && !was.page.closed ? was : context.active();
    let imageSkipped: string | null = null;
    let geometry: Geometry | null = null;
    if (wanted.kind === "close" || !tab || tab.page.closed) imageSkipped = "no-browser";
    else if (context.control.owner !== null) imageSkipped = "person-took-control";
    else if (tab.page.dialogs.pending) imageSkipped = "dialog-open";
    else {
      await within(FRAME_WAIT_MS, valueInWorld<unknown>(tab.page.frames, tab.page.frames.mainFrameId, FRAME_SCRIPT, { awaitPromise: true }));
      geometry = await geometryOf(tab.page);
      if (!geometry) imageSkipped = "page-not-responding";
    }
    const start = before?.geometry ?? null;
    const navigated = Boolean(start && geometry && start.url !== geometry.url);
    const here = geometry ? pageKey(geometry.url) : null;
    if (profile.codeUrl !== null && here !== null && here !== profile.codeUrl) profile.codeUntil = 0;
    if (profile.secretPage !== null && here !== null && here !== profile.secretPage) profile.secretPage = null;
    const typed = wanted.kind === "fill" || wanted.kind === "type";
    const target = before?.target ?? null;
    if (typed && here !== null && ((target?.inFrame && SECRET_TARGET.test(`${target.role ?? ""} ${target.name ?? ""}`)) || (geometry?.focus?.frame === "cross" && geometry.focus.secret))) profile.secretPage = here;
    const step = this.evidence.nextStep();
    if (!imageSkipped) {
      if (geometry && (geometry.unmasked > 0 || (profile.secretPage !== null && profile.secretPage === here))) imageSkipped = "secret-on-screen";
      else if (profile.codeUntil > this.#now()) imageSkipped = "code-recently-typed";
      else if (context.control.owner !== null) imageSkipped = "person-took-control";
    }
    let imagePath: string | null = null;
    let captureMs: number | undefined;
    let scale = 1;
    if (!imageSkipped && tab) {
      const slot = this.evidence.imageTarget(ctx.threadId, ctx.generation, step);
      if ("skipped" in slot) imageSkipped = slot.skipped;
      else {
        const began = this.#now();
        const shot = await within(CAPTURE_MS, context.paused(tab, () => tab.page.screenshot({ format: "jpeg", quality: JPEG_QUALITY })));
        captureMs = this.#now() - began;
        if (context.control.owner !== null) imageSkipped = "person-took-control";
        else if (shot) {
          try { writeFileSync(slot.path, shot.data); imagePath = slot.path; scale = shot.scale; } catch { imageSkipped = "capture-failed"; }
        } else imageSkipped = "capture-failed";
        if (!imagePath) { try { unlinkSync(slot.path); } catch {} }
      }
    }
    const ref = target?.role !== undefined ? { role: target.role, name: target.name ?? "" } : undefined;
    const { marker, why } = markerFor(before?.box ?? null, start, geometry && { ...geometry, dpr: scale }, { navigated, inFrame: target?.inFrame ?? false });
    const label = stepLabel(`agent_browser_${wanted.kind}`, wanted.args, ref, labelFocus(start?.focus ?? null, geometry?.focus ?? null), ctx.botId);
    const report = facts.health;
    const entry: StepRecord = {
      v: 1, step, at: this.#now() - facts.engineMs, botId: ctx.botId, botName: sanitizePageText(ctx.botName, 100),
      threadId: ctx.threadId, generation: ctx.generation, turnId: ctx.turnId(),
      tool: `agent_browser_${wanted.kind}`, kind: wanted.kind,
      action: ctx.label ? sanitizePageText(ctx.label, 200, ctx.botId) : label,
      ok: facts.ok,
      target: target ? { ...target, box: before?.box ?? null } : null,
      page: geometry ? {
        url: sanitizeUrl(geometry.url), title: sanitizePageText(scrubHeldSecrets(geometry.title, ctx.botId), 200, ctx.botId),
        viewport: { w: geometry.vw, h: geometry.vh, dpr: geometry.dpr },
        scrollBefore: start ? { x: start.sx, y: start.sy } : null, scrollAfter: { x: geometry.sx, y: geometry.sy }, navigated,
      } : null,
      marker, markerWhy: why,
      verify: typed && geometry ? {
        focus: geometry.focus ? { role: geometry.focus.role, name: sanitizePageText(geometry.focus.name, 120), editable: geometry.focus.editable, valueLength: geometry.focus.valueLength } : null,
        landed: geometry.focus?.frame === "cross" ? null : Boolean(geometry.focus?.editable && geometry.focus.valueLength > 0),
      } : null,
      // Null where nothing was read: unknown, never "no errors". Console lines and uncaught errors are not read at all.
      health: report ? { late: null, after: {
        requests: report.failedRequests.map((request) => {
          let host = "", path = "";
          try { const url = new URL(request.url); host = url.host; path = url.pathname; } catch {}
          return { method: request.method, host, path, status: request.status, type: request.resourceType, firstParty: request.firstParty };
        }),
        errors: [], console: report.log.map((line) => ({ level: line.level, text: line.text })), pending: [],
      } } : null,
      timing: { engineMs: Math.round(facts.engineMs), ...(captureMs !== undefined ? { captureMs: Math.round(captureMs) } : {}) },
      image: null, imageSkipped,
    };
    try { await this.evidence.commit(clean(entry), imagePath); }
    catch {
      if (imagePath) { try { unlinkSync(imagePath); } catch {} }
      return null;
    }
    return step;
  }

  /** A saved sign-in: a step with no picture, and none for a minute after a one-time code unless the page leaves its address. */
  async signIn(key: string, ctx: StepContext | undefined, outcome: { ok: boolean; host?: string; filled?: string[] }, tab: Tab | null): Promise<number | null> {
    const profile = this.#profile(key);
    if (outcome.ok && outcome.filled?.includes("code")) {
      profile.codeUntil = this.#now() + CODE_LATCH_MS;
      profile.codeUrl = tab && !tab.page.closed ? pageKey(tab.page.url()) : null;
    }
    if (!ctx?.record) return null;
    const what = (outcome.filled ?? []).map((field) => field === "code" ? "one-time code" : field);
    const action = outcome.ok
      ? `Signed in with the saved login for ${sanitizePageText(outcome.host ?? "this site", 120)}${what.length ? ` (${what.join(" and ")})` : ""}`
      : `Could not sign in with a saved login${outcome.host ? ` on ${sanitizePageText(outcome.host, 120)}` : ""}`;
    return this.note(ctx, { tool: "fill_login", action, ok: outcome.ok });
  }

  async note(ctx: StepContext | undefined, fact: { tool: string; action?: string; ok: boolean }): Promise<number | null> {
    if (!ctx?.record || !this.evidence.accepts(ctx.threadId)) return null;
    const step = this.evidence.nextStep();
    try {
      await this.evidence.commit(clean({
        v: 1, step, at: this.#now(), botId: ctx.botId, botName: sanitizePageText(ctx.botName, 100), threadId: ctx.threadId, generation: ctx.generation,
        turnId: ctx.turnId(), tool: fact.tool, kind: fact.tool.replace(/^agent_browser_/u, ""), action: fact.action ?? stepLabel(fact.tool, {}), ok: fact.ok,
        image: null, imageSkipped: "no-screenshot",
      }), null);
      return step;
    } catch { return null; }
  }
}
