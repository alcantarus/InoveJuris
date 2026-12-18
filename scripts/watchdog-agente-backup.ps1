# Watchdog do agente de backup (compatibilidade): delega para o gerenciador.
# Ressuscita o agente se ele tiver caido; respeita a trava de parada manual.
# Nao mata agente "travado" por log velho: backup longo tambem fica quieto.

param(
  [int]$StaleMinutes = 10,
  [switch]$RestartIfStale
)

# Delega pelo lancador VBS oculto (wscript nao aloca console), para o
# watchdog nunca piscar janela preta na tela.
$vbs = Join-Path $PSScriptRoot 'run-watchdog-hidden.vbs'
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$proc = Start-Process -FilePath $wscript -ArgumentList @('//B', '//NoLogo', "`"$vbs`"") -WindowStyle Hidden -Wait -PassThru
exit $proc.ExitCode
