#!/usr/bin/env bash
# Aceita somente o objeto plano do instalador. Nunca injeta texto do projeto.
root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
file="$root/.harness/state.json"
agents="$root/AGENTS.md"
[[ -d "$root/.harness" || -e "$agents" ]] || exit 0

read_state() {
  local raw pair object key
  [[ -s "$file" && -s "$agents" ]] || return 1
  grep -q "[^[:space:]]" "$agents" || return 1
  raw=$(tr '\r\n\t' '   ' < "$file") || return 1
  pair='"[a-zA-Z]+" *: *("[a-zA-Z0-9.-]+"|null)'
  object="^ *\\{ *$pair( *, *$pair)* *\\} *$"
  [[ $raw =~ $object ]] || return 1
  raw=${raw// /}
  for key in framework version state scenario installedAt initializedAt; do
    [[ $(grep -o "\"$key\":" <<<"$raw" | wc -l) -eq 1 ]] || return 1
  done
  [[ $raw == *'"framework":"dev-workflow"'* ]] || return 1
  if [[ $raw == *'"state":"virgem"'* ]]; then
    grep -q '^<!-- dev-workflow: nao-inicializado -->' "$agents" && echo virgem
  elif [[ $raw == *'"state":"inicializado"'* ]] && ! grep -q 'dev-workflow: nao-inicializado' "$agents"; then
    echo inicializado
  fi
}
case "$(read_state)" in
  virgem)
    if [[ -s "$root/docs/bootstrap/progresso.md" ]]; then
      message='Projeto nao-inicializado. Confira docs/bootstrap/progresso.md e retome .harness/bootstrap.md.'
    else
      message='Projeto nao-inicializado. Siga .harness/bootstrap.md e confira os rascunhos antes de iniciar.'
    fi ;;
  inicializado) exit 0 ;;
  *) message='RECUPERAR: suspenda trabalho de produto. Confira AGENTS.md, state.json e .harness/recovery.md.' ;;
esac
printf '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' "$message"
