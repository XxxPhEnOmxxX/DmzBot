# SecLists common passwords provenance

Server mode refuses a password that is in a list of the most common ones
(OWASP ASVS 2.1.7). The list is from Daniel Miessler's SecLists, MIT
License ([LICENSE](LICENSE)).

| Field | Value |
| --- | --- |
| Repository | <https://github.com/danielmiessler/SecLists> |
| Commit | `91d72945791b7f544a88b0a2a96f702fcc9abe79` |
| File | `Passwords/Common-Credentials/10k-most-common.txt` |
| SHA-256 of the file | `68782d6a4a19a4768d5f15dd66bd534e7a33055cc755411e33f16d18c50fdcce` |
| Entries | 10,001 |

It is checked in as `server/identity/common-passwords.txt`: the upstream
file unchanged, after one added first line that names this origin and
license. `server/identity/password.ts` reads it, and
`scripts/bundle-server.mjs` copies it and the license beside the bundled
server.

To update it, download the same file from a newer commit, keep the first
line, and change the commit and digest above.
