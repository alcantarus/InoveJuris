# Watchdog do Agente Local de Backup (InoveJuris)
# - Verifica se o agente está rodando.
# - Se parado (ou travado sem log recente), reinicia.
# - Pode ser executado manualmente ou por tarefa agendada (a cada 1 min).

param(
  [int]$StaleMinutes = 10,
  [switch]$RestartIfStale
)

$ErrorActionPreference = 'SilentlyContinue'
$ProjectDir = 'C:\InoveTecnologia\InoveJuris'
$AgentScript = Join-Path $ProjectDir 'local-agent.js'
$StartCmd = Join-Path $ProjectDir 'scripts\start-local-agent.cmd'
$LogDir = 'C:\Backups'
$OutLog = Join-Path $LogDir 'agent.log'
$OutLogAlt = Join-Path $LogDir 'agent.out.log'
$WatchdogLog = Join-Path $LogDir 'watchdog.log'

if (!(Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }

function Write-WLog([string]$msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -Path $WatchdogLog -Value $line -Encoding UTF8
}

function Get-AgentProcesses {
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine -match 'local-agent\.js' }
}

function Start-Agent {
  if (!(Test-Path $StartCmd)) {
    Write-WLog "ERRO: start-local-agent.cmd não encontrado em $StartCmd"
    return $false
  }
  Start-Process -WindowStyle Hidden cmd.exe -ArgumentList "/c `"$StartCmd`"" | Out-Null
  Start-Sleep -Seconds 3
  $p = Get-AgentProcesses
  if ($p) {
    $ids = ($p | Select-Object -ExpandProperty ProcessId) -join ','
    Write-WLog "Agente reiniciado (PID(s): $ids)."
    return $true
  }
  Write-WLog "ERRO: tentativa de reinício não resultou em processo node local-agent.js."
  return $false
}

$procs = @(Get-AgentProcesses)

if (-not $procs -or $procs.Count -eq 0) {
  Write-WLog "Agente não encontrado. Reiniciando..."
  [void](Start-Agent)
  exit 0
}

# Se estiver rodando, opcionalmente detectar travamento por log sem atualização.
if ($RestartIfStale) {
  $lastWrite = $null
  $candidates = @($OutLog, $OutLogAlt) | Where-Object { Test-Path $_ } | Get-Item | Sort-Object LastWriteTime -Descending
  if ($candidates -and $candidates.Count -gt 0) { $lastWrite = $candidates[0].LastWriteTime }

  if ($lastWrite) {
    $ageMin = (New-TimeSpan -Start $lastWrite -End (Get-Date)).TotalMinutes
    if ($ageMin -gt $StaleMinutes) {
      $ids = ($procs | Select-Object -ExpandProperty ProcessId)
      Write-WLog "Agente possivelmente travado (log sem atualização há $([int]$ageMin) min, limite $StaleMinutes). Matando PID(s): $($ids -join ',') e reiniciando."
      foreach ($id in $ids) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
      Start-Sleep -Seconds 2
      [void](Start-Agent)
      exit 0
    }
  }
}

# Saudável (rodando). Não loga toda hora para não inflar log; só saída silenciosa.
exit 0

