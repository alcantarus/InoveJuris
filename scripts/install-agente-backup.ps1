# Instala o agente de backup em segundo plano (InoveJuris), sem administrador:
# tarefa de logon + watchdog de 5 minutos, sobe o agente oculto e mostra o status.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-agente-backup.ps1

$ErrorActionPreference = 'Stop'
$manager = Join-Path $PSScriptRoot 'agente-backup.ps1'

foreach ($step in @('Install', 'Start', 'Status')) {
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File $manager $step
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
exit 0
