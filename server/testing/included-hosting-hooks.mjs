// Loaded with --import in isolated fixtures when DMZ_TEST_INCLUDED_HOSTING=1: the server starts holding the app hosting relay
// that DMZ_CLOUD_HOSTING_URL and DMZ_CLOUD_HOSTING_TOKEN name, as a Cloud plan's does. holdIncludedServices
// (server/included-services.ts) starts every server with no relay at all and drops the tokens from the environment, so
// without this seam no fixture has included hosting. The relay is a loopback stand-in (relayOnlyService refuses any other
// plain-http address), and only the hosting relay is kept: the other included services stay empty.
import { registerHooks } from 'node:module';

if (!process.env.DMZ_DATA_DIR || process.env.DMZ_DATA_DIR !== process.env.HOME || process.env.DMZ_TEST_INCLUDED_HOSTING !== '1') {
  throw new Error('The included hosting seam requires an explicitly isolated fixture');
}
const hosting = { DMZ_CLOUD_HOSTING_URL: process.env.DMZ_CLOUD_HOSTING_URL, DMZ_CLOUD_HOSTING_TOKEN: process.env.DMZ_CLOUD_HOSTING_TOKEN };
if (!/^http:\/\/127\.0\.0\.1:\d{1,5}(?:\/[A-Za-z0-9_-]+)*$/.test(hosting.DMZ_CLOUD_HOSTING_URL ?? '') || !hosting.DMZ_CLOUD_HOSTING_TOKEN) {
  throw new Error('The included hosting seam requires a loopback relay and its token');
}
globalThis.__dmzTestIncludedHosting = hosting;
const services = new URL('../included-services.ts', import.meta.url).href;
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== services) return result;
    const source = String(result.source);
    const anchor = 'held = includedFrom({});';
    if (!source.includes(anchor)) throw new Error('The included hosting seam changed');
    return { ...result, source: source.replace(anchor, 'held = includedFrom(globalThis.__dmzTestIncludedHosting);') };
  },
});
