# Releasing

A release is assembled by hand and left as a **draft prerelease**; a person
publishes it ([ADR 0009](architecture/decisions/0009-release-manual-em-rascunho.md)).
It carries the Windows installer (`DmzBot-<version>-setup.exe` and the
byte-identical `DmzBot-setup.exe`), the provisioning package for a company's VM
(`dmzbot-deploy-<version>.tar.gz` and its cosign signature
`dmzbot-deploy-<version>.tar.gz.sigstore.json`) and `SHA256SUMS.txt`. The
server image and the VM's edge are published to `ghcr.io/xxxphenomxxx/dmzbot`
and `ghcr.io/xxxphenomxxx/dmzbot-caddy` only when the release is published, and
only into private packages. There is no macOS or Linux desktop build,
no npm package in the release, no mirror repository and no update feed: the
desktop and the server update by hand (`UPDATE_SOURCE` is `none`).

## Cut a release

1. **Bump the version.** Run **Actions → Prepare next release → Run workflow**
   (patch, minor or custom). It opens a version-bump PR; merging it releases
   nothing. A bump by hand needs `node scripts/record-data-format.mjs` too
   (see Data format and rollback).
2. **Write the notes** in `docs/releases/<version>.md`, in PT-BR: what the
   version is, how to install the desktop and the server, the SmartScreen
   warning and that nothing updates by itself. Merge them with the bump or
   after it.
3. **Assemble the draft.** Run **Actions → Release → Run workflow** on `main`
   (or give `ref`). From one pinned commit it:
   - refuses a version already published, or one with no notes file;
   - waits for `CI` on the commit (`scripts/release-ci.mjs`, see
     [CI job selection](ci.md#main-and-releases));
   - builds the Windows installer and proves the packaged server, its browser
     and that the package has no `app-update.yml`;
   - builds the server image and the edge image through `docker.yml` and
     proves the server, the UI, the browser and the sandbox in it, without
     publishing;
   - packs the provisioning package (`scripts/pack-deploy.sh`), signs it with
     cosign as `release.yml` at the ref it runs from, and checks that signature;
   - creates or updates the draft `v<version>`, marked prerelease, uploads the
     installers, the package, its signature and `SHA256SUMS.txt`, and checks
     the uploaded bytes.

   It needs no secret. A re-run keeps notes edited on the draft and replaces
   its files. `ship_without_ci` skips the CI wait, for emergencies only.
4. **Review the draft** on GitHub: install `DmzBot-setup.exe` on Windows with
   throwaway data and check that the app opens and shows the version
   (`.claude/skills/windows-release/SKILL.md`).
5. **Publish the draft.** Publishing creates the tag and starts `docker.yml`'s
   `publish` job. It pushes both images by digest, describes each with an
   SBOM, scans it (a critical vulnerability with a fix fails the job), and only
   then signs it with cosign as `docker.yml` at the release's tag, with the
   SBOM attached. It refuses to log in to GHCR, and again to sign, unless both
   packages are private (`scripts/ghcr-private.sh`). An image that fails after
   the push stays unsigned, and a VM never starts an unsigned image. The first
   time, prepare the two packages first (below).
6. Once published, add the notes to the Announcements list with
   `node scripts/release-notes-feed.mjs <version> <notes.md> --date <publishedAt>`
   and merge that change ([Announcements](announcements.md#what-each-release-brought)).

The installer artifact in Actions lasts one day: on a public repository any
signed-in GitHub user can download it.

The docs changelog (`apps/docs`) lists published, non-prerelease releases of
this repository and caches them for five minutes.

### Before the first publish: the two image packages

The repository is public; its images are not. A package that the first push
created would get a visibility nobody chose, so the `publish` job refuses a
package it cannot read yet. Once, before the first release is published:

1. With a classic token that has `write:packages`, push any small image as
   `ghcr.io/xxxphenomxxx/dmzbot:placeholder` and as
   `ghcr.io/xxxphenomxxx/dmzbot-caddy:placeholder`. A package pushed from the
   command line starts private.
2. In each package's settings, check that it is **Private**, and under
   **Manage Actions access** add this repository with the **Write** role.
3. Delete the token if it was made only for this.

## Data format and rollback

Each release records the data-folder formats it writes and reads:
**Prepare next release** resolves the latest published (non-draft,
non-prerelease) stable release and runs `scripts/record-data-format.mjs --published`,
refusing the bump if `DATA_FORMAT` would skip past an unpublished reader and
writing `server/data-format-released.json` into the version-bump commit. The
next release's changes are tested against that record, so a version never
writes data the last published release cannot read
([CONTRIBUTING.md, "Changing how data is stored"](../CONTRIBUTING.md#changing-how-data-is-stored)).
A version bump made by hand needs the same command, or
`server/data-format.test.ts` fails on the mismatched version.

## Promote a release to stable

Until there is an update channel (change 2026-12-12-06), nothing promotes a
release to stable: `promote-stable.yml` still checks for a `linux/arm64`
image, which the release no longer builds.


Self-hosted servers do not follow the newest release: they follow `stable`.
A release becomes stable only after our own Clouds have run it for 48 hours.
Then run **Actions → Promote to stable → Run workflow** with the version
(`X.Y.Z`) and tick that the 48 hours are done.

The workflow builds nothing. It:

1. refuses a version that is not a published, full release, or that was
   published less than 48 hours ago (`urgent` skips the wait, for a fix that
   cannot wait);
2. checks that the release's server image has `linux/amd64` and `linux/arm64`,
   and reads its digest and the Cloud home image's;
3. refuses to move stable back to an older version unless `allow_older` is
   ticked;
4. moves the `stable` tag of `ghcr.io/xxxphenomxxx/dmzbot` and of
   `ghcr.io/xxxphenomxxx/dmzbot-cloud-home` to those digests;
5. commits `stable.json` (version, both images by digest, and every version
   that was stable in the last 90 days) to the `channels` branch. When that
   fails after the tags moved, the tags are put back to the digests the
   published record still names.

It reads the current record before it writes the next one. Only a `channels`
branch that does not exist counts as "no record yet"; any other failure to read
it stops the run, so a network error never skips the move-back check or drops
the history.

Servers read
`https://raw.githubusercontent.com/XxxPhEnOmxxX/DmzBot/channels/stable.json`:
the update check (`server/update-check.ts`) for the version, and
`deploy/update.sh` for the image to pull. `latest` still follows `main` and is
never moved by this workflow. Running it again with the same version changes
nothing, and repairs a run that stopped between the tag and the record.
Until a first version is promoted, both fall back to the newest release. The
`channels` branch is written only by this workflow; do not edit it by hand.
The checks live in `scripts/stable-channel.mjs`.

### How a server takes an update

One routine, in the two places that can run it. A server cannot replace its
own container, so neither is the server process: a connected server's update
is the connector's `update` job, and a standalone Docker Compose install's is
`deploy/update.sh`, run on the host by its owner. They are two programs (the
connector drives a container it made itself through the Docker API and has no
shell; a Compose install has to be swapped by `docker compose` on the host),
held to the same steps and the same promises:

| Step | Connector (`connector/src/home.ts`) | Standalone (`deploy/update.sh`) |
| --- | --- | --- |
| Image by digest, before anything stops | `ensureImage`, `checkImage` | `docker pull` of the record's `…@sha256:…` |
| Room for the copy | `ensureRoomForCopy` | `room_for_copy` |
| Stop, copy `/data` aside | `stopAndCopy` → volume `dmzbot-snapshot` | `stop_server` (checked stopped), `copy_aside` → a new volume `<project>_data-before-update-<time>`, compared with the data file by file; the copy before it is removed only then |
| Never older | the update runner refuses an older image (exit 5) | `older_reason`: by the version the server reports; exit 5 unless `--allow-older` |
| Start the new image | `createContainer`, `startHome` | `DMZ_IMAGE` in `.env`, `docker compose up -d` |
| Healthy, and bots can start | signed health report names the image; the bot box still passes every check it passed before | `/api/health` three times running, the version it reports, `dmzbot doctor` if it passed before, Caddy |
| On failure | `rollBack`: old image and the copy, reply `update_rolled_back` | `roll_back`: the copy (into a new folder, checked, then swapped in), `.env` and the old image, exit 1 with the reason; a restore that fails keeps the journal, exit 2 |
| Interrupted | the operation in `home.json`; `recover` at the next start | `.update/journal`; a hangup is ignored, Ctrl-C undoes at once, and the next run keeps a healthy new version or asks before it puts data back |
| Run twice | a job id is answered again, never run again | "already runs …, nothing to do" |

`connector/test/home.test.ts` and `connector/e2e/run.sh` hold the connector to
this; `scripts/testing/deploy-update.test.ts` holds the script to it. A change
to one side's steps belongs in the other too.

## Why the gates exist

Each verification step in `release.yml` maps to a real incident from the
hand-cut releases of the project DmzBot comes from: stale build output, a bare
import killing the packaged server on launch while every check stayed green,
and helper paths resolving outside the app after bundling. Don't remove a
gate without reading the comment above it.

## Bundled browser gates

Desktop builds also stage a pinned engine and Chromium Headless Shell before
packaging. Checks before packaging validate complete resources and upstream hashes;
native browser smoke tests run on the packaged output. See [browser packaging](browser-packaging.md) for update ownership,
license provenance and Linux sandbox constraints. Missing browser resources
must fail the build, not ship an installer that downloads them on first use.
