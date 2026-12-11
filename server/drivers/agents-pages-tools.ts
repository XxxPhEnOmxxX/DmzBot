// The agents catalog's page tools and the internal route behind each. A page is published for its owner only: this
// server hosts it, and no public pages service exists.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

const PAGE_TOOL_ROUTES: Readonly<Record<string, string>> = { publish_page: "pages/publish", unpublish_page: "pages/unpublish" };
export const PAGE_TOOL_NAMES: ReadonlySet<string> = new Set(Object.keys(PAGE_TOOL_ROUTES));

export async function callPageTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse(`/api/internal/${PAGE_TOOL_ROUTES[name]}`, { method: "POST", body: JSON.stringify(name === "publish_page" ? { ...args, visibility: "owner" } : args) });
  return ok ? { text: String(body.text ?? "Done.") } : { text: String(body.error ?? "Publishing failed. Try again shortly."), isError: true };
}

const PAGE_ID = { type: "string", pattern: "^[a-z0-9]{20,63}$", description: "The page's id, the first part of its link." };

export const PAGE_TOOL_DEFINITIONS = [
  {
    name: "publish_page",
    description:
      "Publish a page you made to a link only the person can open, on a device signed in to this server, when they ask to publish or keep it: an .html file, or a folder with an index.html (static files and data, up to 5 MB). Publishing the same path again, or passing page_id, updates it. For others to open it, use their own hosting, such as Netlify. For a data dashboard, follow the data-dashboards skill.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        path: { type: "string", description: "The file or folder, in your working folder." },
        title: { type: "string", maxLength: 200, description: "A short name for the page." },
        page_id: PAGE_ID,
        live: { type: "boolean", description: "True republishes it when its folder changes; open copies reload." },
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
];
