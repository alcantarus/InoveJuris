# Gerenciador do Agente Local de Backup (InoveJuris) em segundo plano.
#
# Uso (PowerShell, sem administrador):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Start
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Status
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Logs -Tail 80
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Stop
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Restart
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Install
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\agente-backup.ps1 Uninstall
#
# - Start sobe o node local-agent.js OCULTO (sem janela), com stdout/stderr
#   redirecionados para .local-agent\logs\ dentro da pasta do projeto.
# - Install cria, para o usuario atual (sem admin), uma tarefa agendada de
#   logon + um watchdog a cada 5 minutos que ressuscita o agente se ele cair.
#   As tarefas chamam wscript.exe (sem console) -> VBS oculto -> PowerShell
#   oculto. Chamar powershell.exe direto da tarefa alocava uma janela preta
#   por um instante a cada watchdog, mesmo com -WindowStyle Hidden.
# - Stop grava uma trava de "parado manualmente": o watchdog respeita a trava
#   e nao ressuscita o agente ate o proximo Start/Restart.
# - Nenhum segredo e lido ou gravado aqui; o agente le o .env.local sozinho.

param(
  [ValidateSet('Start', 'Stop', 'Restart', 'Status', 'Logs', 'Watchdog', 'Install', 'Uninstall')]
  [string]$Action = 'Status',
  [int]$Tail = 80,
  [switch]$Follow
)

$ErrorActionPreference = 'Stop'

$ScriptDir = $PSScriptRoot
if (-not $ScriptDir) { $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path }
$ProjectDir = Split-Path -Parent $ScriptDir
$AgentScript = Join-Path $ProjectDir 'local-agent.js'
$ManagerScript = Join-Path $ScriptDir 'agente-backup.ps1'

$RuntimeDir = Join-Path $ProjectDir '.local-agent'
$LogDir = Join-Path $RuntimeDir 'logs'
$OutLog = Join-Path $LogDir 'agent.log'
$ErrLog = Join-Path $LogDir 'agent.err.log'
$ManagerLog = Join-Path $LogDir 'manager.log'
$PidFile = Join-Path $RuntimeDir 'agent.pid.json'
$StopFlag = Join-Path $RuntimeDir 'parado-manualmente.flag'

$LogonTaskName = 'InoveJuris-AgenteBackup'
$WatchdogTaskName = 'InoveJuris-AgenteBackup-Watchdog'
$LegacyWatchdogTaskName = 'InoveJuris-AgenteBackup-Watchdog'
$LegacyStartupVbsName = 'InoveJuris - Agente de Backup.vbs'

function Ensure-Dirs {
  foreach ($dir in @($RuntimeDir, $LogDir)) {
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  }
}

function Write-ManagerLog([string]$Message) {
  Ensure-Dirs
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Add-Content -Path $ManagerLog -Value $line -Encoding UTF8
}

function Resolve-Node {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source -and (Test-Path $cmd.Source)) { return $cmd.Source }
  $candidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
  )
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path $candidate)) { return $candidate }
  }
  throw 'Node.js nao encontrado (node.exe fora do PATH e fora de Program Files\nodejs). Instale o Node 20+ e tente de novo.'
}

function Get-AgentProcesses {
  # Qualquer node rodando local-agent.js conta: o lock do agente e global
  # (C:\Backups\agent.lock), entao uma segunda instancia encerraria sozinha.
  $procs = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -match 'local-agent\.js' })
  return $procs
}

function Save-PidFile([int]$ProcessId, [string]$NodePath) {
  Ensure-Dirs
  $info = [ordered]@{
    pid = $ProcessId
    started_at = (Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK')
    node = $NodePath
    script = $AgentScript
    project_dir = $ProjectDir
    out_log = $OutLog
    err_log = $ErrLog
  }
  $info | ConvertTo-Json | Set-Content -Path $PidFile -Encoding UTF8
}

function Rotate-Log([string]$Path, [long]$MaxBytes = 10485760) {
  if (-not (Test-Path $Path)) { return }
  $item = Get-Item $Path
  if ($item.Length -lt $MaxBytes) { return }
  # agent.log -> agent.1.log -> agent.2.log -> agent.3.log (descarta o mais velho)
  $base = $Path -replace '\.log$', ''
  $oldest = "$base.3.log"
  if (Test-Path $oldest) { Remove-Item $oldest -Force }
  foreach ($n in @(2, 1)) {
    $src = "$base.$n.log"
    $dst = "$base.$($n + 1).log"
    if (Test-Path $src) { Move-Item $src $dst -Force }
  }
  Move-Item $Path "$base.1.log" -Force
}

function Show-LogTail([int]$Lines) {
  foreach ($path in @($OutLog, $ErrLog)) {
    if (Test-Path $path) {
      Write-Host "--- $path (ultimas $Lines linhas) ---"
      Get-Content $path -Tail $Lines -ErrorAction SilentlyContinue
    }
  }
}

function Start-Agent([switch]$FromWatchdog) {
  Ensure-Dirs

  if ($FromWatchdog -and (Test-Path $StopFlag)) {
    Write-ManagerLog 'Watchdog: agente parado manualmente (trava presente); nao reinicia.'
    return 0
  }

  $existing = @(Get-AgentProcesses)
  if ($existing.Count -gt 0) {
    $ids = ($existing | ForEach-Object { $_.ProcessId }) -join ', '
    Write-Host "Agente ja esta rodando em segundo plano (PID $ids). Nada a fazer."
    Write-ManagerLog "Start ignorado: agente ja rodando (PID $ids)."
    return 0
  }

  if (-not (Test-Path $AgentScript)) { throw "Agente nao encontrado: $AgentScript" }
  $node = Resolve-Node
  if (-not (Test-Path (Join-Path $ProjectDir '.env.local'))) {
    Write-Host 'AVISO: .env.local nao encontrado na pasta do projeto; o agente pode falhar ao subir. Veja o log.' -ForegroundColor Yellow
  }

  Rotate-Log $OutLog
  Rotate-Log $ErrLog

  # Limpa a trava de parada manual: Start explicito sempre sobe o agente.
  if (Test-Path $StopFlag) { Remove-Item $StopFlag -Force }

  $proc = Start-Process -FilePath $node `
    -ArgumentList ('"{0}"' -f $AgentScript) `
    -WorkingDirectory $ProjectDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $OutLog `
    -RedirectStandardError $ErrLog `
    -PassThru

  Save-PidFile -ProcessId $proc.Id -NodePath $node
  Write-ManagerLog "Agente iniciado oculto (PID $($proc.Id), node $node)."

  Start-Sleep -Seconds 4
  $alive = Get-Process -Id $proc.Id -ErrorAction SilentlyContinue
  if (-not $alive) {
    Write-Host 'ERRO: o agente encerrou logo apos subir. Ultimas linhas do log:' -ForegroundColor Red
    Show-LogTail 30
    Write-ManagerLog "ERRO: agente (PID $($proc.Id)) encerrou logo apos subir."
    return 1
  }

  Write-Host "Agente rodando em segundo plano (PID $($proc.Id)), sem janela."
  Write-Host "Log: $OutLog"
  Write-Host "Erros: $ErrLog"
  return 0
}

function Stop-Agent {
  Ensure-Dirs
  # Trava primeiro: o watchdog nao pode ressuscitar no meio da parada.
  Set-Content -Path $StopFlag -Value (Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK') -Encoding UTF8

  $procs = @(Get-AgentProcesses)
  if ($procs.Count -eq 0) {
    Write-Host 'Agente ja esta parado.'
    if (Test-Path $PidFile) { Remove-Item $PidFile -Force }
    Write-ManagerLog 'Stop: agente ja estava parado.'
    return 0
  }

  $ids = @($procs | ForEach-Object { [int]$_.ProcessId })
  Write-Host "Parando o agente (PID $($ids -join ', '))..."
  foreach ($id in $ids) { Stop-Process -Id $id -ErrorAction SilentlyContinue }

  $deadline = (Get-Date).AddSeconds(10)
  $remaining = $ids
  while ((Get-Date) -lt $deadline -and $remaining.Count -gt 0) {
    Start-Sleep -Milliseconds 500
    $remaining = @($ids | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
  }
  foreach ($id in $remaining) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }

  if (Test-Path $PidFile) { Remove-Item $PidFile -Force }
  Write-Host 'Agente parado. O watchdog nao vai ressuscitar ate o proximo Start.'
  Write-ManagerLog "Agente parado (PID $($ids -join ', '))."
  return 0
}

function Get-TaskState([string]$Name) {
  $task = Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
  if (-not $task) { return 'nao instalada' }
  return "instalada (estado: $($task.State))"
}

function Show-Status {
  Ensure-Dirs
  $procs = @(Get-AgentProcesses)
  if ($procs.Count -gt 0) {
    foreach ($p in $procs) {
      $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
      $since = if ($gp) { $gp.StartTime.ToString('dd/MM/yyyy HH:mm:ss') } else { '?' }
      $memMb = if ($gp) { [math]::Round($gp.WorkingSet64 / 1MB, 1) } else { '?' }
      Write-Host "Agente: RODANDO em segundo plano (PID $($p.ProcessId), desde $since, $memMb MB)"
    }
  } else {
    Write-Host 'Agente: PARADO'
  }
  if (Test-Path $StopFlag) {
    Write-Host 'Trava de parada manual: PRESENTE (watchdog nao reinicia; rode Start para voltar)'
  }
  Write-Host "Tarefa de logon ($LogonTaskName): $(Get-TaskState $LogonTaskName)"
  Write-Host "Watchdog 5 min ($WatchdogTaskName): $(Get-TaskState $WatchdogTaskName)"
  foreach ($path in @($OutLog, $ErrLog)) {
    if (Test-Path $path) {
      $item = Get-Item $path
      Write-Host "Log $path ($([math]::Round($item.Length / 1KB, 1)) KB, atualizado $($item.LastWriteTime.ToString('dd/MM/yyyy HH:mm:ss')))"
    } else {
      Write-Host "Log $path (ainda nao existe)"
    }
  }
  Write-Host ''
  Show-LogTail 5
  return 0
}

function Show-Logs {
  Ensure-Dirs
  foreach ($path in @($OutLog, $ErrLog)) {
    if (-not (Test-Path $path)) { New-Item -ItemType File -Path $path -Force | Out-Null }
  }
  if ($Follow) {
    Write-Host "Seguindo $OutLog e $ErrLog (Ctrl+C para sair)..."
    Get-Content @($OutLog, $ErrLog) -Tail $Tail -Wait -ErrorAction SilentlyContinue
    return 0
  }
  Show-LogTail $Tail
  return 0
}

function Install-Autostart {
  Ensure-Dirs
  # wscript.exe nao aloca console: e ele quem a tarefa agendada chama, para
  # nao piscar janela preta na tela. O VBS sobe o PowerShell com janela 0.
  $wscriptExe = Join-Path $env:SystemRoot 'System32\wscript.exe'
  if (-not (Test-Path $wscriptExe)) { throw "wscript.exe nao encontrado: $wscriptExe" }
  $startVbs = Join-Path $ScriptDir 'start-local-agent-hidden.vbs'
  $watchdogVbs = Join-Path $ScriptDir 'run-watchdog-hidden.vbs'
  foreach ($vbs in @($startVbs, $watchdogVbs)) {
    if (-not (Test-Path $vbs)) { throw "Lancador oculto nao encontrado: $vbs" }
  }
  $userId = "$env:USERDOMAIN\$env:USERNAME"
  $principal = New-ScheduledTaskPrincipal -UserId $userId -LogonType Interactive -RunLevel Limited

  $startArgs = "//B //NoLogo `"$startVbs`""
  $startAction = New-ScheduledTaskAction -Execute $wscriptExe -Argument $startArgs -WorkingDirectory $ProjectDir
  $logonTrigger = New-ScheduledTaskTrigger -AtLogOn -User $userId
  $logonSettings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $LogonTaskName -Action $startAction -Trigger $logonTrigger `
    -Principal $principal -Settings $logonSettings -Force | Out-Null
  Write-Host "Tarefa de logon instalada: $LogonTaskName (sobe o agente oculto ao entrar no Windows, sem admin)."

  $watchdogArgs = "//B //NoLogo `"$watchdogVbs`""
  $watchdogAction = New-ScheduledTaskAction -Execute $wscriptExe -Argument $watchdogArgs -WorkingDirectory $ProjectDir
  $watchdogTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
  $watchdogSettings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $WatchdogTaskName -Action $watchdogAction -Trigger $watchdogTrigger `
    -Principal $principal -Settings $watchdogSettings -Force | Out-Null
  Write-Host "Watchdog instalado: $WatchdogTaskName (a cada 5 minutos; ressuscita se cair, respeita Stop manual)."

  # Remove o atalho antigo da pasta Inicializar para nao subir duas vezes.
  $legacyVbs = Join-Path (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup') $LegacyStartupVbsName
  if (Test-Path $legacyVbs) {
    Remove-Item $legacyVbs -Force
    Write-Host "Atalho antigo removido da pasta Inicializar: $legacyVbs"
  }

  Write-ManagerLog 'Autostart instalado (logon + watchdog 5 min, usuario atual, sem admin).'
  return 0
}

function Uninstall-Autostart {
  foreach ($name in @($LogonTaskName, $WatchdogTaskName)) {
    $task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($task) {
      Unregister-ScheduledTask -TaskName $name -Confirm:$false
      Write-Host "Tarefa removida: $name"
    } else {
      Write-Host "Tarefa nao existia: $name"
    }
  }
  $legacyVbs = Join-Path (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup') $LegacyStartupVbsName
  if (Test-Path $legacyVbs) {
    Remove-Item $legacyVbs -Force
    Write-Host "Atalho antigo removido: $legacyVbs"
  }
  Write-Host 'Autostart removido. O agente que estiver rodando continua ate o Stop.'
  Write-ManagerLog 'Autostart removido.'
  return 0
}

$exitCode = 0
switch ($Action) {
  'Start' { $exitCode = Start-Agent }
  'Stop' { $exitCode = Stop-Agent }
  'Restart' {
    [void](Stop-Agent)
    # Restart e um Start explicito: limpa a trava que o Stop acabou de gravar.
    if (Test-Path $StopFlag) { Remove-Item $StopFlag -Force }
    $exitCode = Start-Agent
  }
  'Status' { $exitCode = Show-Status }
  'Logs' { $exitCode = Show-Logs }
  'Watchdog' {
    if (@(Get-AgentProcesses).Count -eq 0) {
      $exitCode = Start-Agent -FromWatchdog
    } else {
      $exitCode = 0
    }
  }
  'Install' { $exitCode = Install-Autostart }
  'Uninstall' { $exitCode = Uninstall-Autostart }
}
exit $exitCode
