// Loaded with --import (through NODE_OPTIONS) in an isolated server-mode fixture, never bundled: GitHub, as the import of
// a skill reads it, is one repository served from memory. Any other address is fetched as always.
import { fakeGitHub } from './fake-github.ts';

if (!process.env.DMZ_DATA_DIR || process.env.DMZ_DATA_DIR !== process.env.HOME) throw new Error('The GitHub stand-in requires an explicitly isolated fixture');

globalThis.fetch = fakeGitHub({
  'example/skills': { 'skills/invoices/SKILL.md': '---\nname: invoices\ndescription: Checks invoices.\n---\n\nREAD EVERY INVOICE TWICE\n' },
}, { passThrough: globalThis.fetch }).fetch;
