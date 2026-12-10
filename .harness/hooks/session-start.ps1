# Hook opcional de SessionStart do Claude Code: com .harness/state.json virgem,
# injeta o aviso da trava do primeiro uso; caso contrario, nao imprime nada.
# Mantenha este arquivo em ASCII (Windows PowerShell 5.1).

$projectDir = $env:CLAUDE_PROJECT_DIR
if ([string]::IsNullOrEmpty($projectDir)) { $projectDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot) }
$statePath = Join-Path $projectDir '.harness/state.json'
if (-not (Test-Path -LiteralPath $statePath)) { exit 0 }

$raw = [IO.File]::ReadAllText($statePath)
if ($raw -notmatch '"state"\s*:\s*"virgem"') { exit 0 }

$message = 'Projeto nao inicializado (AGENTS.md com o marcador dev-workflow: nao-inicializado). ' +
    'A unica acao permitida e ler .harness/bootstrap.md e conduzir o bootstrap com grilling; recuse qualquer outro pedido e ofereca comecar o bootstrap.'
$output = @{ hookSpecificOutput = @{ hookEventName = 'SessionStart'; additionalContext = $message } }
$output | ConvertTo-Json -Compress -Depth 3
exit 0
