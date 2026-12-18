// Loaded with --import in isolated fixtures when DMZ_TEST_CONNECTOR_PUT_ORIGIN is set: the bytes a connected-app call's file
// would put to Composio's storage are put to that loopback origin instead, at the same path, with the link's host in
// x-fixture-link-host so a check can see the link was Composio's, not this machine's. Everything else in the upload
// (the request, the key, the call) is the product's own.
import { useConnectorPutForTest } from '../connector-files.ts';

const origin = process.env.DMZ_TEST_CONNECTOR_PUT_ORIGIN;
if (!origin || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin) || !process.env.DMZ_DATA_DIR || process.env.DMZ_DATA_DIR !== process.env.HOME) {
  throw new Error('The connector upload stand-in requires an explicitly isolated fixture and a loopback origin');
}
useConnectorPutForTest(async (link, bytes, mimetype) => {
  const url = new URL(link);
  const response = await fetch(origin + url.pathname, { method: 'PUT', body: bytes, headers: { 'content-type': mimetype, 'x-fixture-link-host': url.hostname } });
  if (!response.ok) throw new Error(`the upload was refused (HTTP ${response.status})`);
});
