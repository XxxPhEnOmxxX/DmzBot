# Build image for Anthropic's OSS Scanner (https://github.com/anthropics/oss-scanner).
#
# The scanner builds this with the repository as the build context (BuildKit
# reads .oss-scanner/Dockerfile.dockerignore in place of the root .dockerignore,
# so the unit tests and docs stay in while node_modules, build output and .env
# files stay out),
# then runs the image with NO network. Everything the server, the web UI and
# the unit tests need is fetched here. The bots' Chrome and the
# mobile apps are left out: neither the harness server nor its unit tests use
# them. See .oss-scanner/threat_model.md for what to look at and how to run it.
#
# Try it like the scanner does:
#   docker build -f .oss-scanner/Dockerfile -t dmz-scan .
#   docker run --rm --network none dmz-scan pnpm exec vitest run server/request-auth.test.ts

# Same Node version as the root Dockerfile and CI (scripts/node-minimum.test.mjs).
FROM node:26.15.1-bookworm-slim

# git: tests create throwaway repositories and the engine drivers shell out to
# it. procps: process-tree tests read `ps`. curl: for reproducers against a
# running server.
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
       ca-certificates curl git procps \
  && rm -rf /var/lib/apt/lists/*

# Never download a Playwright browser during install.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# Scanner contract: the checkout lives at /src.
COPY . /src
WORKDIR /src

# pnpm at exactly package.json#packageManager; Node 25 and newer carry no corepack.
RUN npm install -g pnpm@10.33.0 --no-audit --no-fund

# Every workspace member from the committed lockfile. `prepare` (git hooks)
# is a no-op here because the build context has no .git.
RUN pnpm install --frozen-lockfile

# The shipped artifacts: the bundled harness server (dist-server/) and the web
# UI (dist/), as the root Dockerfile builds them.
RUN pnpm build:server && pnpm exec vite build

# Cheap smoke run of core security suites, so a broken image shows in the
# build log. A failing test does not fail the build.
RUN timeout 600 pnpm exec vitest run \
      server/request-auth.test.ts \
      server/browser/egress/gate.test.ts \
      server/browser/egress/policy.test.ts \
  || echo "WARNING: smoke tests reported failures"

CMD ["bash"]
