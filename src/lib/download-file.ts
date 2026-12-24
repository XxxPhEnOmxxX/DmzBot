// A route that answers a file instead of JSON: refusals read as `api()` reads them, and the file goes to the browser.
import { ApiError } from "../state/api";
import { lacksAdminScope } from "./admin-scope";
import { serverFetch } from "./relay-server";
import { saveBlob } from "./save-blob";
import { serverErrorText } from "./server-error";
import { noteRefusedRequest } from "./session-ended";
import { forgetSharedSession } from "./session-reuse";

/** Asks with a JSON body and resolves to the name the file was saved under. */
export async function downloadFile(path: string, body: unknown): Promise<string> {
  const res = await serverFetch(path, { method: "POST", headers: new Headers({ "content-type": "application/json" }), body: JSON.stringify(body) });
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1];
  if (res.ok && name) {
    saveBlob(await res.blob(), name);
    return name;
  }
  const refusal = await res.json().catch(() => ({}));
  const message = typeof refusal?.error?.message === "string" ? refusal.error.message : typeof refusal?.error === "string" ? refusal.error : `${res.status} ${res.statusText}`;
  const refused = new ApiError(serverErrorText(refusal, message), res.status, refusal);
  if (res.status === 401 || res.status === 403) forgetSharedSession();
  if (res.status === 401 || (res.status === 403 && !lacksAdminScope(refused))) noteRefusedRequest();
  throw refused;
}
