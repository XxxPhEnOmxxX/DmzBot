# Launcher: the rules are in scripts/changes.mjs, which reads one file per change (ADR 0039).
& node (Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts/changes.mjs') --check
exit $LASTEXITCODE
