import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// A stand-in for `cosign verify` that is as exact as the real one about what the VM asks it (2026-12-12-09, Task 5): it
// answers only for a signature recorded with the same identity, the same issuer and the same image, and says "no matching
// signatures" for everything else. The tests record what the release's workflow would have signed, and what anyone else could.
const ROOT = join(import.meta.dirname, "..", "..");

export const COSIGN_IDENTITY = (version: string) => `https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v${version}`;
export const COSIGN_ISSUER = "https://token.actions.githubusercontent.com";

/** The stand-in. FAKE_COSIGN_SIGNED names the file of signatures (`identity issuer tag-reference digest` per line) and FAKE_COSIGN_LOG the file that keeps every call. */
export const FAKE_COSIGN = `#!/bin/sh
echo "cosign $*" >> "$FAKE_COSIGN_LOG"
identity="" issuer="" ref=""
while [ $# -gt 0 ]; do
  case "$1" in
    verify) ;;
    --certificate-identity) identity=$2; shift ;;
    --certificate-oidc-issuer) issuer=$2; shift ;;
    *) ref=$1 ;;
  esac
  shift
done
while read -r want_identity want_issuer want_ref digest; do
  [ "$want_identity" = "$identity" ] && [ "$want_issuer" = "$issuer" ] || continue
  case "$ref" in
    "$want_ref" | *"@$digest")
      echo "Verification for $ref --" >&2
      printf '[{"critical":{"identity":{"docker-reference":"x"},"image":{"docker-manifest-digest":"%s"},"type":"cosign container image signature"},"optional":null}]\\n' "$digest"
      exit 0
      ;;
  esac
done < "$FAKE_COSIGN_SIGNED"
echo "Error: no matching signatures: none of the expected identities matched what was in the certificate" >&2
exit 1
`;

/** deploy/lib/verify.sh as it is, but pinning the stand-in's checksum instead of cosign's: the one thing a test may not change in the real file. */
export function verifyLibFor(fakeCosign: string = FAKE_COSIGN) {
  const real = readFileSync(join(ROOT, "deploy", "lib", "verify.sh"), "utf8");
  const pin = /^VERIFY_COSIGN_SHA256=([0-9a-f]{64})$/m.exec(real)?.[1];
  if (!pin) throw new Error("deploy/lib/verify.sh pins no cosign checksum");
  return real.replace(pin, createHash("sha256").update(fakeCosign).digest("hex"));
}

/** One signature, as a line of the file FAKE_COSIGN_SIGNED names. */
export function signature(identity: string, issuer: string, ref: string, digest: string) {
  return `${identity} ${issuer} ${ref} ${digest}\n`;
}

export function writeSignatures(file: string, lines: string[]) {
  writeFileSync(file, lines.join(""));
}
