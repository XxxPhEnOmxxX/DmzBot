# shellcheck shell=sh
# What the VM checks before it runs an image (2026-12-12-09, Task 5): deploy/install.sh and deploy/update.sh both load this
# file. POSIX sh, as `curl … | sh` and update.sh run it.
#
#   - cosign, installed at a fixed version and checksum, and checked again before each use;
#   - the GHCR token, which comes from a file or standard input and is kept for root alone;
#   - an image's signature, checked by digest against DmzBot's own docker.yml at the release's tag, with no way around:
#     a signature that does not match is a refusal, never a warning, and no setting turns the check off.
#
# Every function that fails says why on standard error and returns 1. None of them prints the token, and none of them
# takes it as an argument, which any process on the machine can read.

# SECURITY: assigned, never defaulted from the environment: nothing the caller's shell sets replaces these pins.
VERIFY_COSIGN_VERSION=v3.1.6
VERIFY_COSIGN_SHA256=318a99ade4156a0c4113aa983b46c0a0830fa7896a096c63121ee47b610a94c6
VERIFY_COSIGN_URL=https://github.com/sigstore/cosign/releases/download/$VERIFY_COSIGN_VERSION/cosign-linux-amd64
# The workflow that signs the images (.github/workflows/docker.yml, job publish), as GitHub's token names it, and who issues it.
VERIFY_REPOSITORY=XxxPhEnOmxxX/DmzBot
VERIFY_ISSUER=https://token.actions.githubusercontent.com
VERIFY_USER=dmzbot

verify_say() { printf '%s\n' "$*" >&2; }

# The sha256 of file $1, or nothing when it cannot be read.
verify_sha256() {
  sha256sum "$1" 2>/dev/null | cut -d' ' -f1
}

# cosign_checked FILE: 0 only when FILE is the approved cosign, byte for byte.
cosign_checked() {
  [ -f "$1" ] || {
    verify_say "cosign is not at $1."
    return 1
  }
  [ "$(verify_sha256 "$1")" = "$VERIFY_COSIGN_SHA256" ] || {
    verify_say "The file at $1 is not the approved cosign ($VERIFY_COSIGN_VERSION): its checksum differs."
    return 1
  }
}

# cosign_install FILE: the approved cosign at FILE. Left alone when it is there and has the checksum; otherwise downloaded
# from sigstore's GitHub release, and kept only when what came has the checksum.
cosign_install() {
  ci_dest=$1
  [ "$(uname -m)" = x86_64 ] || {
    verify_say "cosign is installed here for x86_64 only, and this machine is $(uname -m)."
    return 1
  }
  if [ -f "$ci_dest" ] && [ "$(verify_sha256 "$ci_dest")" = "$VERIFY_COSIGN_SHA256" ]; then
    chmod 755 "$ci_dest"
    return 0
  fi
  mkdir -p "$(dirname "$ci_dest")" || return 1
  ci_tmp=$(mktemp "$ci_dest.XXXXXX") || return 1
  if ! curl -fsSL --max-time 180 "$VERIFY_COSIGN_URL" -o "$ci_tmp"; then
    rm -f "$ci_tmp"
    verify_say "cosign $VERIFY_COSIGN_VERSION could not be downloaded from $VERIFY_COSIGN_URL. Check this server's outbound HTTPS."
    return 1
  fi
  if [ "$(verify_sha256 "$ci_tmp")" != "$VERIFY_COSIGN_SHA256" ]; then
    rm -f "$ci_tmp"
    verify_say "What was downloaded as cosign $VERIFY_COSIGN_VERSION has the wrong checksum, so it was not installed."
    return 1
  fi
  chmod 755 "$ci_tmp" && mv -f "$ci_tmp" "$ci_dest"
}

# ghcr_token_store SOURCE DEST: the token in SOURCE (a file, or - for standard input) kept at DEST, 600, in a folder of
# root's alone when this makes it. One line of letters, digits and _ (as GitHub's tokens are); anything else is refused
# without being repeated.
ghcr_token_store() {
  gt_source=$1 gt_dest=$2
  if [ "$gt_source" = - ]; then
    gt_raw=$(cat && printf x) || return 1
  else
    [ -f "$gt_source" ] || {
      verify_say "$gt_source is not a file. Write the GHCR token in a file, chmod 600 it, and give its path."
      return 1
    }
    gt_raw=$(cat "$gt_source" && printf x) || return 1
  fi
  gt_raw=${gt_raw%x}
  gt_token=${gt_raw%
}
  case "$gt_token" in
    "") verify_say "The GHCR token is empty." && return 1 ;;
    *[!A-Za-z0-9_]*) verify_say "The GHCR token must be one line of letters, digits and _, as GitHub's tokens are." && return 1 ;;
  esac
  gt_folder=$(dirname "$gt_dest")
  [ -d "$gt_folder" ] || install -d -m 700 "$gt_folder" || return 1
  gt_tmp=$(umask 077 && mktemp "$gt_dest.XXXXXX") || return 1
  if ! printf '%s\n' "$gt_token" >"$gt_tmp" || ! chmod 600 "$gt_tmp" || ! mv -f "$gt_tmp" "$gt_dest"; then
    rm -f "$gt_tmp"
    return 1
  fi
}

# ghcr_login TOKEN_FILE: Docker signs in to ghcr.io with the token on standard input, never in an argument.
ghcr_login() {
  [ -f "$1" ] || {
    verify_say "There is no GHCR token at $1."
    return 1
  }
  docker login ghcr.io -u "$VERIFY_USER" --password-stdin <"$1" >/dev/null || {
    verify_say "ghcr.io did not accept the token in $1. Make a classic token with read:packages, store it again, and run this again."
    return 1
  }
}

# image_verify COSIGN IMAGE VERSION: IMAGE (repo:vX.Y.Z, or repo@sha256:…) is signed by docker.yml of this repository at
# the tag of release VERSION. Prints the image as repo@sha256:… by the digest cosign verified, which is the only name the
# caller may use afterwards. Refuses, saying why, otherwise; there is nothing to fall back to.
image_verify() {
  iv_cosign=$1 iv_image=$2 iv_version=$3
  printf '%s' "$iv_version" | grep -Eqx '[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?' || {
    verify_say "'$iv_version' is not a released version, like 0.1.151."
    return 1
  }
  printf '%s' "$iv_image" | grep -Eqx '[A-Za-z0-9/._:@-]+' || {
    verify_say "'$iv_image' is not an image name."
    return 1
  }
  case "$iv_image" in
    *@sha256:*)
      iv_repo=${iv_image%%@*}
      iv_named=${iv_image#*@}
      printf '%s' "$iv_named" | grep -Eqx 'sha256:[0-9a-f]{64}' || {
        verify_say "$iv_image does not name a sha256 digest."
        return 1
      }
      ;;
    *)
      case "${iv_image##*/}" in
        *:?*) iv_repo=${iv_image%:*} iv_named="" ;;
        *)
          verify_say "$iv_image names no tag or digest."
          return 1
          ;;
      esac
      ;;
  esac
  iv_errors=$(mktemp) || return 1
  if ! iv_answer=$("$iv_cosign" verify \
    --certificate-identity "https://github.com/$VERIFY_REPOSITORY/.github/workflows/docker.yml@refs/tags/v$iv_version" \
    --certificate-oidc-issuer "$VERIFY_ISSUER" \
    "$iv_image" 2>"$iv_errors"); then
    cat "$iv_errors" >&2
    rm -f "$iv_errors"
    verify_say "$iv_image is not signed by this repository's docker.yml at v$iv_version, so it is not used."
    return 1
  fi
  rm -f "$iv_errors"
  iv_digests=$(printf '%s' "$iv_answer" | grep -Eo '"docker-manifest-digest" *: *"sha256:[0-9a-f]{64}"' | grep -Eo 'sha256:[0-9a-f]{64}' | sort -u)
  case "$iv_digests" in
    "" | *"
"*)
      verify_say "cosign did not give exactly one digest for $iv_image, so it is not used."
      return 1
      ;;
  esac
  if [ -n "$iv_named" ] && [ "$iv_digests" != "$iv_named" ]; then
    verify_say "cosign verified $iv_digests, not the $iv_named that was asked for, so it is not used."
    return 1
  fi
  printf '%s@%s\n' "$iv_repo" "$iv_digests"
}
