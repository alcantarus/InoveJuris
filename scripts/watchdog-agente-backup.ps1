# Watchdog do agente de backup (compatibilidade): delega para o gerenciador.
# Ressuscita o agente se ele tiver caido; respeita a trava de parada manual.
# Nao mata agente "travado" por log velho: backup longo tambem fica quieto.

param(
  [int]$StaleMinutes = 10,
  [switch]$RestartIfStale
)

$manager = Join-Path $PSScriptRoot 'agente-backup.ps1'
& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File $manager Watchdog
exit $LASTEXITCODE
