#!/bin/bash
# The e2e's stand-in for cosign (2026-12-12-09, Task 8). Real keyless verification needs GitHub's token, Fulcio and Rekor, so
# no job of this repository can sign an image with the identity docker.yml has at a tag. This stand-in takes the place of
# cosign for deploy/lib/verify.sh and is as strict as the real one about what the VM asks of it:
#   - only `verify --certificate-identity ID --certificate-oidc-issuer ISSUER IMAGE`; any other flag (a key, a switch that
#     skips the log) is refused, so a change that weakens the call is caught here;
#   - it answers only for an image whose digest has a signature, made by the e2e (signing.sh, e2e_sign) with its own key
#     over exactly the identity, issuer and digest the call names; anything else is "no matching signatures", exit 1;
#   - it prints the JSON the real one prints, with the digest it verified.
# Every call is kept in calls.log, which the e2e reads. The registry is the one on the runner (plain HTTP on localhost).
set -u
DIR=/var/lib/dmzbot-e2e-cosign
printf 'cosign %s\n' "$*" >>"$DIR/calls.log"
[ "${1:-}" = verify ] || { echo "e2e cosign: it only verifies" >&2; exit 2; }
shift
identity="" issuer="" image=""
while [ $# -gt 0 ]; do
  case $1 in
    --certificate-identity) identity=${2:-}; shift ;;
    --certificate-oidc-issuer) issuer=${2:-}; shift ;;
    -*) echo "e2e cosign: a flag the VM never passes: $1" >&2; exit 2 ;;
    *) [ -z "$image" ] || { echo "e2e cosign: two images" >&2; exit 2; }; image=$1 ;;
  esac
  shift
done
if [ -z "$identity" ] || [ -z "$issuer" ] || [ -z "$image" ]; then echo "e2e cosign: identity, issuer and image are all required" >&2; exit 2; fi
case $image in
  *@sha256:*) digest=sha256:${image##*@sha256:} ;;
  *)
    host=${image%%/*} rest=${image#*/}
    digest=$(curl -sfI -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json' \
      "http://$host/v2/${rest%:*}/manifests/${rest##*:}" | tr -d '\r' | sed -n 's/^[Dd]ocker-[Cc]ontent-[Dd]igest: //p')
    ;;
esac
case $digest in sha256:????????????????????????????????????????????????????????????????) ;; *) echo "Error: $image is not in the registry" >&2; exit 1 ;; esac
for record in "$DIR/sigs/${digest#sha256:}".*; do
  [ -f "$record" ] || continue
  base64 -d "$record" >"$DIR/.sig.bin" 2>/dev/null || continue
  if printf '%s\n%s\n%s\n' "$identity" "$issuer" "$digest" | openssl dgst -sha256 -verify "$DIR/pub.pem" -signature "$DIR/.sig.bin" >/dev/null 2>&1; then
    echo "Verification for $image --" >&2
    printf '[{"critical":{"identity":{"docker-reference":"%s"},"image":{"docker-manifest-digest":"%s"},"type":"cosign container image signature"},"optional":null}]\n' "${image%%[:@]*}" "$digest"
    exit 0
  fi
done
echo "Error: no matching signatures: none of the expected identities matched what was in the certificate" >&2
exit 1
