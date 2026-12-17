// What `ui launch` hands a suite in server mode, as the fixture's owner: the session for its own requests, the script
// token for its headless verbs.
import { fixtureFetch } from "../../server/testing/fixture-fetch.ts";
import type { PreviewFixture } from "./preview-fixture.ts";

export interface LaunchedHandle {
  url: string;
  cookie?: string;
  token?: string;
}

/** The owner of a launched handle: `fixtureFetch(url, init, asOwner(info))`, `runControlDmz(argv, { env: asOwner(info).env })`. */
export function asOwner(info: LaunchedHandle): { cookie: string; env: { DMZBOT_URL: string; DMZBOT_TOKEN: string } } {
  if (!info.cookie || !info.token) throw new Error("this handle carries no owner: it was launched with --local-mode");
  return { cookie: info.cookie, env: { DMZBOT_URL: info.url, DMZBOT_TOKEN: info.token } };
}

/** A launched handle as `mountPreview` and `fixtureApi` take a fixture. */
export function previewOf(info: LaunchedHandle): PreviewFixture {
  return { info: { url: info.url }, auth: asOwner(info) };
}

/** A JSON request as the owner; a non-2xx answer throws with the server's own words. */
export async function ownerRequest(info: LaunchedHandle, path: string, init: RequestInit = {}): Promise<any> {
  const response = await fixtureFetch(`${info.url}${path}`, { ...init, headers: { "content-type": "application/json" } }, asOwner(info));
  const body = await response.json();
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${response.status} ${JSON.stringify(body)}`);
  return body;
}
