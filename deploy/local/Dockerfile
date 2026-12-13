# DmzBot publishes no image of its own yet, so there is no default: without --build-arg BASE_IMAGE=registry/image:vX.Y.Z
# the FROM below is empty and the build stops there.
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER root
ARG ENGINES="@anthropic-ai/claude-code @openai/codex"
RUN if [ -n "$ENGINES" ]; then npm install -g $ENGINES; fi
USER dmzbot
