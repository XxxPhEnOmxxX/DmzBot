#!/usr/bin/env bash
# shellcheck shell=bash
# What deploy/e2e/run.sh and deploy/e2e/update.sh share to run the real installer and update.sh over images this job built
# (2026-12-12-09, Task 8). Sourced, never run.
#
# The VM trusts one signer, docker.yml of this repository at a release's tag, and nothing in deploy/ can be told to trust
# another: no variable, no flag. No job here can sign as that workflow, so the e2e does not weaken the check, it stands in for
# cosign (deploy/e2e/test-cosign.sh, which verifies a signature of its own key over exactly the identity, issuer and digest the
# VM asks for) and runs COPIES of the scripts that differ from deploy/'s in the few lines that name the real cosign and the
# real registry. Each copy is made here by one sed per line and compared with the original: the diff must be exactly those
# lines, so what runs is the file in the repository, byte for byte, apart from them.
#   - deploy/lib/verify.sh: VERIFY_COSIGN_SHA256 (the stand-in's) and the registry `docker login` signs in to;
#   - deploy/install.sh: the two image names, which are ghcr.io/xxxphenomxxx/dmzbot and -caddy at the version's tag.
# Nothing is ever signed with the real identity; the signer's key is made here and lives in root's folder for this run.

E2E_REGISTRY=${E2E_REGISTRY:-localhost:5000}
E2E_COSIGN_DIR=/var/lib/dmzbot-e2e-cosign
E2E_ISSUER=https://token.actions.githubusercontent.com
# What the VM must ask for, written out here and not read from deploy/lib/verify.sh: a change to either is a failure.
e2e_identity() { printf 'https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v%s' "$1"; }

# The files deploy/install.sh downloads from its source, as the package the release publishes would hold them.
E2E_PACKAGE_FILES=(
  deploy/install.sh
  deploy/update.sh
  deploy/update-runner.sh
  deploy/backup.sh
  deploy/restore.sh
  deploy/health.sh
  deploy/lib/verify.sh
  deploy/lib/caddyfile.sh
  deploy/caddy/Caddyfile.template
  deploy/box/prepare-host.sh
  deploy/box/compose.box.yaml
  deploy/box/profiles/seccomp-dmz-home.json
  deploy/box/profiles/dmz-home-narrow.apparmor
)

# e2e_registry_digest IMAGE: the digest the registry holds for the tag in IMAGE (host:port/name:tag).
e2e_registry_digest() {
  local host=${1%%/*} rest=${1#*/}
  curl -sfI -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json' \
    "http://$host/v2/${rest%:*}/manifests/${rest##*:}" | tr -d '\r' | sed -n 's/^[Dd]ocker-[Cc]ontent-[Dd]igest: //p'
}

# e2e_signing_setup: a new key, and the stand-in cosign beside it. Prints nothing; e2e_cosign_sha says its checksum.
e2e_signing_setup() {
  local here
  here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
  sudo rm -rf "$E2E_COSIGN_DIR"
  sudo install -d -m 700 "$E2E_COSIGN_DIR" "$E2E_COSIGN_DIR/sigs"
  sudo openssl genrsa -out "$E2E_COSIGN_DIR/key.pem" 2048 2>/dev/null
  sudo openssl rsa -in "$E2E_COSIGN_DIR/key.pem" -pubout -out "$E2E_COSIGN_DIR/pub.pem" 2>/dev/null
  sudo install -m 755 "$here/test-cosign.sh" "$E2E_COSIGN_DIR/cosign"
  sudo touch "$E2E_COSIGN_DIR/calls.log"
}
e2e_cosign_sha() { sudo sha256sum "$E2E_COSIGN_DIR/cosign" | cut -d' ' -f1; }

# e2e_sign IMAGE VERSION: the signature of the digest the registry holds for IMAGE (host:port/name:tag), as the workflow at
# v$VERSION would have made it. A VERSION that is not the tag of the image is how a wrong signer is made.
e2e_sign() {
  local digest signature at
  digest=$(e2e_registry_digest "$1")
  [ -n "$digest" ] || { echo "e2e: the registry has no $1" >&2; return 1; }
  signature=$(printf '%s\n%s\n%s\n' "$(e2e_identity "$2")" "$E2E_ISSUER" "$digest" | sudo openssl dgst -sha256 -sign "$E2E_COSIGN_DIR/key.pem" | base64 -w0)
  at=$(sudo find "$E2E_COSIGN_DIR/sigs" -name "${digest#sha256:}.*" | wc -l)
  printf '%s\n' "$signature" | sudo tee "$E2E_COSIGN_DIR/sigs/${digest#sha256:}.$at" >/dev/null
}

# e2e_changed_lines ORIGINAL COPY: how many lines the copy has that the original has not.
e2e_changed_lines() { diff "$1" "$2" | grep -c '^>' || true; }

# e2e_patched_verify OUT: deploy/lib/verify.sh with the stand-in's checksum and the runner's registry.
e2e_patched_verify() {
  local original=${E2E_ROOT:?}/deploy/lib/verify.sh
  sed -e "s|^VERIFY_COSIGN_SHA256=.*|VERIFY_COSIGN_SHA256=$(e2e_cosign_sha)|" -e "s|docker login ghcr\.io -u|docker login $E2E_REGISTRY -u|" "$original" >"$1"
  [ "$(e2e_changed_lines "$original" "$1")" = 2 ] || { echo "e2e: verify.sh has changed: its copy does not differ in exactly the two lines the e2e changes" >&2; return 1; }
}

# e2e_patched_installer OUT: deploy/install.sh with the two image names on the runner's registry.
e2e_patched_installer() {
  local original=${E2E_ROOT:?}/deploy/install.sh
  sed -e "s|\"ghcr\\.io/\$IMAGE_REPO|\"$E2E_REGISTRY/dmzbot|" "$original" >"$1"
  chmod 755 "$1"
  [ "$(e2e_changed_lines "$original" "$1")" = 2 ] || { echo "e2e: install.sh has changed: its copy does not differ in exactly the two image names" >&2; return 1; }
}

# e2e_stage_package FOLDER: the package, as a release would leave it, in FOLDER (file://FOLDER is the installer's source).
e2e_stage_package() {
  local file
  rm -rf "$1"
  for file in "${E2E_PACKAGE_FILES[@]}"; do
    install -D -m 755 "${E2E_ROOT:?}/$file" "$1/$file"
  done
  e2e_patched_verify "$1/deploy/lib/verify.sh" && e2e_patched_installer "$1/deploy/install.sh"
}
