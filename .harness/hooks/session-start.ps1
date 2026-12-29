# Somente mensagens fixas. Nunca injete texto do projeto.
$rootDir = $env:CLAUDE_PROJECT_DIR
if (!$rootDir) { $rootDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot) }
$file = Join-Path $rootDir '.harness/state.json'
$agents = Join-Path $rootDir 'AGENTS.md'
if (!(Test-Path -LiteralPath "$rootDir/.harness") -and !(Test-Path -LiteralPath $agents)) { exit 0 }
$message = 'RECUPERAR: suspenda trabalho de produto. Confira AGENTS.md, state.json e .harness/recovery.md.'
try {
    $raw = [IO.File]::ReadAllText($file)
    $contract = [IO.File]::ReadAllText($agents)
    $pair = '"[a-zA-Z]+"\s*:\s*("[a-zA-Z0-9.-]+"|null)'
    if ([string]::IsNullOrWhiteSpace($contract) -or $raw -cnotmatch "^\s*\{\s*$pair(\s*,\s*$pair)*\s*\}\s*$") { throw 'formato' }
    foreach ($key in 'framework','version','state','scenario','installedAt','initializedAt') {
        if ([regex]::Matches($raw, ('"' + $key + '"\s*:')).Count -ne 1) { throw 'campo' }
    }
    $data = $raw | ConvertFrom-Json -ErrorAction Stop
    if ($data.framework -cne 'dev-workflow') { throw 'framework' }
    if ($data.state -ceq 'virgem' -and $contract.StartsWith('<!-- dev-workflow: nao-inicializado -->')) {
        $message = 'Projeto nao-inicializado. Siga .harness/bootstrap.md e confira os rascunhos antes de iniciar.'
        if (Test-Path -LiteralPath "$rootDir/docs/bootstrap/progresso.md" -PathType Leaf) {
            $message = 'Projeto nao-inicializado. Confira docs/bootstrap/progresso.md e retome .harness/bootstrap.md.'
        }
    }
    if ($data.state -ceq 'inicializado' -and !$contract.Contains('dev-workflow: nao-inicializado')) { exit 0 }
} catch {
    # Mantenha a orientacao de recuperacao.
}
@{ hookSpecificOutput = @{ hookEventName = 'SessionStart'; additionalContext = $message } } | ConvertTo-Json -Compress -Depth 3
exit 0
