// The agents catalog's page tools and the internal route behind each. A page is published for its owner only; someone
// without an account reads it through a public link the person confirms (ADR 0026).
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

const PAGE_TOOL_ROUTES: Readonly<Record<string, string>> = { publish_page: "pages/publish", unpublish_page: "pages/unpublish", page_links: "page-links" };
export const PAGE_TOOL_NAMES: ReadonlySet<string> = new Set(Object.keys(PAGE_TOOL_ROUTES));

export async function callPageTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse(`/api/internal/${PAGE_TOOL_ROUTES[name]}`, { method: "POST", body: JSON.stringify(name === "publish_page" ? { visibility: "owner", ...args } : args) });
  return ok ? { text: String(body.text ?? "Done.") } : { text: String(body.error ?? (name === "page_links" ? "The link could not be changed. Try again shortly." : "Publishing failed. Try again shortly.")), isError: true };
}

const PAGE_ID = { type: "string", pattern: "^[a-z0-9]{20,63}$", description: "The page's id, the first part of its link." };

export const PAGE_TOOL_DEFINITIONS = [
  {
    name: "publish_page",
    description:
      "Publish a page you made to a link only the person can open, on a device signed in to this server, when they ask to publish or keep it: an .html file, or a folder with an index.html (static files and data, up to 5 MB). Publishing the same path again, or passing page_id, updates it. For someone without an account, visibility public asks for a public link, which the person confirms. For a data dashboard, follow the data-dashboards skill.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        path: { type: "string", description: "The file or folder, in your working folder." },
        title: { type: "string", maxLength: 200, description: "A short name for the page." },
        page_id: PAGE_ID,
        live: { type: "boolean", description: "True republishes it when its folder changes; open copies reload." },
        visibility: { type: "string", enum: ["owner", "public"] },
        days: { type: "integer", description: "How long the public link lasts." },
      },
      required: ["path", "title"],
    },
  },
  {
    name: "unpublish_page",
    description: "Take a published page down when the person asks; its link stops working. Pass page_id, or the path it was published from.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { page_id: PAGE_ID, path: { type: "string" } },
    },
  },
  {
    name: "page_links",
    description: "The pages' public links, as the person asks. It never gives a link's address.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: { type: "string", enum: ["list", "remove", "new_address", "set_validity", "switch_on", "switch_off"] },
        page_id: PAGE_ID,
        days: { type: "integer", description: "set_validity: from now; 0 = no end date." },
      },
      required: ["action"],
    },
  },
];
