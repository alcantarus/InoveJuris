# setup-vercel-env.ps1
# Adiciona as variáveis do Centro de Backup na Vercel (projeto inove-juris).
#
# Uso (no PowerShell, a partir da raiz do projeto):
#   powershell -ExecutionPolicy Bypass -File .\scripts\vercel-env-setup.ps1
#
# O script:
#   1. garante o login no CLI da Vercel (abre o navegador);
#   2. grava GOOGLE_BACKUP_REDIRECT_URI;
#   3. gera e grava CRON_SECRET (48 caracteres aleatórios);
#   4. pede GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET (secret com entrada oculta);
#   5. opcionalmente grava DATABASE_URL/DIRECT_URL.
#
# Nenhum segredo é impresso na tela nem sai deste computador.

# O CLI da Vercel escreve o banner de versão em stderr. Com 'Stop' o PowerShell
# abortaria o script; usamos 'Continue' e checamos $LASTEXITCODE manualmente.
$ErrorActionPreference = 'Continue'
if (Get-Variable PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot

$redirect = 'https://inove-juris.vercel.app/api/backup/google/callback'

Write-Host '== Centro de Backup: variáveis na Vercel ==' -ForegroundColor Cyan

# Executa o Vercel capturando stdout+stderr e devolvendo código + saída.
function Invoke-Vercel {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$VercelArgs)
  $out = & npx --yes vercel @VercelArgs 2>&1
  [pscustomobject]@{ Code = $LASTEXITCODE; Output = ($out | Out-String).Trim() }
}

# Garante que o projeto está vinculado
if (-not (Test-Path (Join-Path $projectRoot '.vercel\project.json'))) {
  Write-Host 'Projeto não vinculado. Executando vercel link...' -ForegroundColor Yellow
  & npx --yes vercel link
  if ($LASTEXITCODE -ne 0) { throw 'Falha no vercel link.' }
}

# Garante login
Write-Host "`n== Verificando login ==" -ForegroundColor Cyan
$who = Invoke-Vercel whoami
if ($who.Code -ne 0) {
  Write-Host 'Abrindo login da Vercel. Conclua no navegador e volte ao terminal...' -ForegroundColor Yellow
  & npx --yes vercel login
  if ($LASTEXITCODE -ne 0) { throw 'Falha no login da Vercel.' }
  $who = Invoke-Vercel whoami
}
$user = ($who.Output -split "`r?`n" | Where-Object { $_ -and $_ -notmatch 'Vercel CLI' } | Select-Object -Last 1)
Write-Host "Logado como: $user"

function Set-EnvVar {
  param(
    [string]$Name,
    [string]$Value,
    [string]$Environment = 'production',
    [switch]$Sensitive
  )
  if ([string]::IsNullOrWhiteSpace($Value)) {
    Write-Host "Pulado (vazio): $Name" -ForegroundColor DarkGray
    return
  }
  # --value evita o \n que o pipe do PowerShell adicionaria ao segredo.
  $cliArgs = @('env', 'add', $Name, '--environment', $Environment, '--force', '--yes', '--value', $Value)
  if ($Sensitive) { $cliArgs += '--sensitive' }
  $r = Invoke-Vercel @cliArgs
  if ($r.Code -ne 0) { throw "Falha ao adicionar $Name.`n$($r.Output)" }
  Write-Host "OK: $Name ($Environment)" -ForegroundColor Green
}

# 1) Redirect URI (não secreto)
Write-Host "`n== 1) GOOGLE_BACKUP_REDIRECT_URI ==" -ForegroundColor Cyan
Set-EnvVar 'GOOGLE_BACKUP_REDIRECT_URI' $redirect

# 2) CRON_SECRET gerado localmente
Write-Host "`n== 2) CRON_SECRET (gerado) ==" -ForegroundColor Cyan
$cron = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object { [char]$_ })
Set-EnvVar 'CRON_SECRET' $cron -Sensitive
Write-Host 'CRON_SECRET gravado (não será exibido).' -ForegroundColor Green

# 3) Google OAuth
Write-Host "`n== 3) Google OAuth ==" -ForegroundColor Cyan
Write-Host 'Cole os valores criados em https://console.cloud.google.com/auth/clients'
$clientId = Read-Host 'GOOGLE_CLIENT_ID (visível)'
$clientSecretSecure = Read-Host 'GOOGLE_CLIENT_SECRET (oculto)' -AsSecureString
$clientSecret = [System.Net.NetworkCredential]::new('', $clientSecretSecure).Password

if ($clientId) { Set-EnvVar 'GOOGLE_CLIENT_ID' $clientId.Trim() }
if ($clientSecret) { Set-EnvVar 'GOOGLE_CLIENT_SECRET' $clientSecret.Trim() -Sensitive }

# 4) Banco (opcional — só faz sentido em host com pg_dump; na Vercel não roda)
Write-Host "`n== 4) Banco (opcional) ==" -ForegroundColor Cyan
Write-Host 'Na Vercel o pg_dump não existe; preencha apenas se for usar worker/VPS.' -ForegroundColor DarkGray
$dbUrl = Read-Host 'DATABASE_URL/DIRECT_URL do Supabase (Enter para pular)'
if ($dbUrl) { Set-EnvVar 'DATABASE_URL' $dbUrl.Trim() }

# Resumo
Write-Host "`n== Variáveis cadastradas ==" -ForegroundColor Cyan
$ls = Invoke-Vercel env ls
Write-Host $ls.Output

Write-Host "`nPronto! Faça o redeploy para as variáveis valerem:" -ForegroundColor Yellow
Write-Host '  npx --yes vercel --prod' -ForegroundColor Yellow
