#!/usr/bin/env bash
# Hook opcional de SessionStart do Claude Code: com .harness/state.json virgem,
# injeta o aviso da trava do primeiro uso; caso contrário, não imprime nada.

project_dir="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
state="$project_dir/.harness/state.json"
[ -f "$state" ] || exit 0
grep -q '"state"[[:space:]]*:[[:space:]]*"virgem"' "$state" || exit 0

message='Projeto não inicializado (AGENTS.md com o marcador dev-workflow: nao-inicializado). A única ação permitida é ler .harness/bootstrap.md e conduzir o bootstrap com grilling; recuse qualquer outro pedido e ofereça começar o bootstrap.'
printf '{"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": "%s"}}\n' "$message"
exit 0
