# SecLists common passwords provenance

Server mode refuses a password that is in a list of the most common ones
(OWASP ASVS 2.1.7, which asks for the list that meets the password
policy). The list comes from Daniel Miessler's SecLists, MIT License
([LICENSE](LICENSE)).

| Field | Value |
| --- | --- |
| Repository | <https://github.com/danielmiessler/SecLists> |
| Commit | `91d72945791b7f544a88b0a2a96f702fcc9abe79` |
| Source file | `Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt` |
| SHA-256 of the source file | `424a3e03a17df0a2bc2b3ca749d81b04e79d59cb7aeec8876a5a3f308d0caf51` |
| Result | `server/identity/common-passwords.txt`, 10,000 entries |
| SHA-256 of the result, with LF line ends | `ace491931b396501661caa5e0e83990c640e6ed3f219859c95e6d3d6ad932ef7` |

The source file is not checked in. The result is one first line naming the
origin, the filter and the license, then, in the source's order, the first
10,000 distinct entries of 12 to 128 characters. Characters are code
points after NFC, as `passwordRefusal` counts them, and two entries that
differ only in letter case are one. The last one kept is on line 611,665
of the source.

`server/identity/password.ts` reads the result, and
`scripts/bundle-server.mjs` copies it and the license beside the bundled
server.

To redo it, download the source file at the commit above into an empty
folder and run this from the repository root, with the file's path as the
argument:

```sh
node --input-type=module -e '
import { readFileSync, writeFileSync } from "node:fs";
const target = "server/identity/common-passwords.txt";
const header = readFileSync(target, "utf8").split(/\r?\n/)[0];
const seen = new Set(), kept = [];
for (const line of readFileSync(process.argv[1], "utf8").split("\n")) {
  const entry = line.replace(/\r$/, ""), normalized = entry.normalize("NFC");
  const characters = [...normalized].length, folded = normalized.toLowerCase();
  if (characters < 12 || characters > 128 || seen.has(folded)) continue;
  seen.add(folded);
  if (kept.push(entry) === 10000) break;
}
writeFileSync(target, `${[header, ...kept].join("\n")}\n`);
' path/to/the/downloaded/file
```
