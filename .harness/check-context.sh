#!/usr/bin/env bash
# Lançador: as regras ficam em scripts/changes.mjs, que lê um arquivo por mudança (ADR 0039).
exec node "$(dirname "$0")/../scripts/changes.mjs" --check
