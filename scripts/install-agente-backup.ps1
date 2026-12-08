# Instalador/Bootstrap do Agente de Backup + Watchdog (InoveJuris)
# Executar como usuário que ficará logado na máquina do agente.
# Não grava segredos; .env.local deve ser preenchido manualmente.

param(
  [string]$ProjectDir = 'C:\InoveTecnologia\InoveJuris',
  [string]$BackupDir = 'C:\Backups',
  [switch]$SkipWatchdogTask
)

$ErrorActionPreference = 'Stop'

function Write-Step($msg) { Write-Host "[agente] $msg" -ForegroundColor Cyan }

if (!(Test-Path $ProjectDir)) { throw "Pasta do projeto não encontrada: $ProjectDir" }
if (!(Test-Path $BackupDir)) { New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null; Write-Step "Criada pasta $BackupDir" }

$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
$node = if ($nodeCmd) { $nodeCmd.Source } else { $null }
if (-not $node) { $node = 'C:\Program Files\nodejs\node.exe' }
if (!(Test-Path $node)) { throw "Node.js não encontrado. Instale o Node 20+ antes." }
Write-Step "Node: $node"

$startCmd = Join-Path $ProjectDir 'scripts\start-local-agent.cmd'
$cmdContent = "@echo off`r`nrem Mantem o agente local de backup do InoveJuris rodando.`r`ncd /d `"$ProjectDir`"`r`n`"$node`" local-agent.js >> `"$BackupDir\agent.log`" 2>&1`r`n"
Set-Content -Path $startCmd -Value $cmdContent -Encoding ASCII
Write-Step "Atualizado $startCmd"

$startupDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
$vbsPath = Join-Path $startupDir 'InoveJuris - Agente de Backup.vbs'
$vbs = "' Inicia o agente local de backup do InoveJuris sem janela visivel.`r`nSet sh = CreateObject(""WScript.Shell"")`r`nsh.Run """"$startCmd"""", 0, False`r`n"
Set-Content -Path $vbsPath -Value $vbs -Encoding ASCII
Write-Step "Atualizado atalho de logon: $vbsPath"

# .env.local modelo (não sobrescreve existente)
$envLocal = Join-Path $ProjectDir '.env.local'
if (!(Test-Path $envLocal)) {
  @"
# Preencha os valores locais do agente (NÃO commitar)
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
BACKUP_DATABASE_URL=
BACKUP_DIRECT_URL=
BACKUP_ENCRYPTION_KEY=
BACKUP_ENCRYPTION_KEY_ID=k1
BACKUP_POLL_MS=30000
"@ | Set-Content -Path $envLocal -Encoding UTF8
  Write-Step "Criado modelo $envLocal (preencher manualmente)"
} else {
  Write-Step ".env.local já existe (não sobrescrito)"
}

if (-not $SkipWatchdogTask) {
  $watchdogVbs = Join-Path $ProjectDir 'scripts\run-watchdog-hidden.vbs'
  if (!(Test-Path $watchdogVbs)) { throw "Launcher do watchdog não encontrado: $watchdogVbs" }
  $taskName = 'InoveJuris-AgenteBackup-Watchdog'
  $action = "wscript.exe `"$watchdogVbs`""
  schtasks /Create /TN $taskName /SC MINUTE /MO 1 /TR $action /F | Out-Null
  Write-Step "Tarefa agendada criada/atualizada: $taskName (a cada 1 minuto, silenciosa)"
}

Write-Step "Concluído. Próximos passos manuais:"
Write-Host "  1) Preencher $envLocal (DB URL, service role, chave de backup)" -ForegroundColor Yellow
Write-Host "  2) Testar: cd $ProjectDir; node local-agent.js" -ForegroundColor Yellow
Write-Host "  3) Confirmar no app: Configurações > Gestão de Dados & Backup (agente online)" -ForegroundColor Yellow
