// A stand-in for `claude setup-token`: like the real one it needs a terminal, draws with escapes and wraps at its width.
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const FAKE_TOKEN = `sk-ant-oat01-${"fixtureOnly_".repeat(7)}end`;
export const GOOD_CODE = "GOODCODE-12345678#state";

const SOURCE = `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
const mode = process.env.LANG || '';
if (process.argv.slice(2).join(' ') !== 'setup-token' || !process.stdin.isTTY || !process.stdout.isTTY) process.exit(9);
writeFileSync(SEEN, JSON.stringify({ pid: process.pid, home: process.env.HOME, configDir: process.env.CLAUDE_CONFIG_DIR, env: Object.keys(process.env) }));
const wrap = (text) => text.match(new RegExp('.{1,' + process.stdout.columns + '}', 'g')).join('\\r\\n');
const link = (mode === 'evil' ? 'https://evil.example' : 'https://claude.ai') + '/oauth/authorize?code=true&client_id=fixture&state=' + 'x'.repeat(200);
process.stdin.setRawMode(true);
if (mode === 'silent') setInterval(() => {}, 1000);
else {
  process.stdout.write('\\u001b[1mBrowser\\u001b[1Cdidn\\'t open?\\u001b[0m\\r\\n\\u001b]8;id=1;' + link + '\\u0007' + wrap(link) + '\\u001b]8;;\\u0007\\r\\nPaste code here if prompted >');
  let typed = '';
  process.stdin.on('data', (chunk) => {
    const text = chunk.toString();
    if (text !== '\\r') { typed += text; return; }
    if (typed !== GOOD) { process.stdout.write('\\r\\nOAuth\\u001b[1Cerror: Invalid code ' + typed + '\\r\\n'); return; }
    const token = wrap(TOKEN);
    process.stdout.write('\\r\\nYour token:\\r\\n\\u001b[33m' + token.slice(0, 40));
    setTimeout(() => { process.stdout.write(token.slice(40) + '\\u001b[39m\\r\\n'); process.exit(0); }, 50);
  });
}
`;

/** Writes it into `dir` and says where it notes what it was given. */
export function fakeSetupToken(dir: string): { cli: string; seen: string } {
  const cli = join(dir, "claude it's.mjs"), seen = join(dir, "seen.json");
  writeFileSync(cli, SOURCE.replace("SEEN", JSON.stringify(seen)).replace("GOOD)", `${JSON.stringify(GOOD_CODE)})`).replace("wrap(TOKEN)", `wrap(${JSON.stringify(FAKE_TOKEN)})`));
  chmodSync(cli, 0o755);
  return { cli, seen };
}
