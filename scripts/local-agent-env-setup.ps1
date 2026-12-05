# local-agent-env-setup.ps1
# Preenche o .env.local usado pelo local-agent.js (dump real + upload no Drive).
#
# Uso (no PowerShell, a partir da raiz do projeto):
#   powershell -ExecutionPolicy Bypass -File .\scripts\local-agent-env-setup.ps1
#
# O script:
#   1. baixa as variaveis de Production da Vercel para um arquivo temporario;
#   2. mescla no .env.local sem sobrescrever valores ja existentes;
#   3. pede (com entrada oculta) apenas o que faltar;
#   4. permite importar GOOGLE_CLIENT_ID/SECRET do JSON baixado do Google Cloud;
#   5. nunca imprime segredos e apaga o arquivo temporario no final.

$ErrorActionPreference = 'Continue'
if (Get-Variable PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot

if (-not (Test-Path (Join-Path $projectRoot 'local-agent.js'))) {
  throw 'local-agent.js nao encontrado. Rode este script dentro do projeto InoveJuris.'
}

$envFile = Join-Path $projectRoot '.env.local'
$tmpFile = Join-Path $projectRoot '.env.vercel-pull.tmp'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Invoke-Vercel {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$VercelArgs)
  $out = & npx --yes vercel @VercelArgs 2>&1
  [pscustomobject]@{ Code = $LASTEXITCODE; Output = ($out | Out-String).Trim() }
}

function Read-EnvMap {
  param([string]$Path)
  $map = @{}
  if (-not (Test-Path -LiteralPath $Path)) { return $map }
  foreach ($line in Get-Content -LiteralPath $Path -Encoding UTF8) {
    $trim = $line.Trim()
    if (-not $trim -or $trim.StartsWith('#')) { continue }
    $idx = $trim.IndexOf('=')
    if ($idx -lt 1) { continue }
    $map[$trim.Substring(0, $idx).Trim()] = $trim.Substring($idx + 1)
  }
  return $map
}

function Append-EnvLine {
  param([string]$Key, [string]$Value)
  if ([string]::IsNullOrWhiteSpace($Value)) { return }
  $prefix = ''
  if ((Test-Path -LiteralPath $envFile) -and (Get-Item -LiteralPath $envFile).Length -gt 0) {
    $prefix = "`n"
  }
  [System.IO.File]::AppendAllText($envFile, "$prefix$Key=$Value", $utf8NoBom)
}

function Read-SecretText {
  param([string]$Prompt)
  $secure = Read-Host $Prompt -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

Write-Host '== Agente local: variaveis do .env.local ==' -ForegroundColor Cyan

# Projeto vinculado?
if (-not (Test-Path (Join-Path $projectRoot '.vercel\project.json'))) {
  Write-Host 'Projeto nao vinculado. Executando vercel link...' -ForegroundColor Yellow
  & npx --yes vercel link
  if ($LASTEXITCODE -ne 0) { throw 'Falha no vercel link.' }
}

# Login
$who = Invoke-Vercel whoami
if ($who.Code -ne 0) {
  Write-Host 'Abrindo login da Vercel...' -ForegroundColor Yellow
  & npx --yes vercel login
  if ($LASTEXITCODE -ne 0) { throw 'Falha no login da Vercel.' }
}

# Backup do .env.local atual
if (Test-Path -LiteralPath $envFile) {
  $backup = Join-Path $projectRoot ('.env.local.bak-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  Copy-Item -LiteralPath $envFile -Destination $backup
  Write-Host "Backup do .env.local: $backup" -ForegroundColor DarkGray
}

# Pull das variaveis de Production (o que a Vercel permitir ler)
Write-Host "`nBaixando variaveis de Production..." -ForegroundColor Cyan
$pull = Invoke-Vercel env pull $tmpFile --environment=production --yes
if ($pull.Code -ne 0) {
  Write-Host 'Nao foi possivel baixar todas as variaveis. Vou pedir as que faltarem.' -ForegroundColor Yellow
}

$current = Read-EnvMap $envFile
$pulled = Read-EnvMap $tmpFile
$added = @()
foreach ($key in $pulled.Keys) {
  if (-not $current.ContainsKey($key) -or [string]::IsNullOrWhiteSpace($current[$key])) {
    Append-EnvLine $key $pulled[$key]
    $current[$key] = $pulled[$key]
    $added += $key
  }
}
if ($added.Count -gt 0) {
  Write-Host ("Importadas da Vercel: " + ($added -join ', ')) -ForegroundColor Green
} else {
  Write-Host 'Nenhuma variavel nova veio da Vercel.' -ForegroundColor DarkGray
}

# Google OAuth: importar do JSON ou pedir com entrada oculta
$hasClientId = $current.ContainsKey('GOOGLE_CLIENT_ID') -and $current['GOOGLE_CLIENT_ID']
$hasClientSecret = $current.ContainsKey('GOOGLE_CLIENT_SECRET') -and $current['GOOGLE_CLIENT_SECRET']

if (-not $hasClientId -or -not $hasClientSecret) {
  Write-Host "`n== Google OAuth ==" -ForegroundColor Cyan
  $jsonPath = Read-Host 'Caminho do client_secret_*.json (Enter para digitar manualmente)'
  $imported = $false
  if ($jsonPath) {
    $jsonPath = $jsonPath.Trim('"').Trim()
    if (Test-Path -LiteralPath $jsonPath) {
      try {
        $json = Get-Content -LiteralPath $jsonPath -Raw | ConvertFrom-Json
        $client = if ($json.web) { $json.web } elseif ($json.installed) { $json.installed } else { $null }
        if ($client -and $client.client_id -and $client.client_secret) {
          if (-not $hasClientId) { Append-EnvLine 'GOOGLE_CLIENT_ID' $client.client_id; $current['GOOGLE_CLIENT_ID'] = $client.client_id; $hasClientId = $true }
          if (-not $hasClientSecret) { Append-EnvLine 'GOOGLE_CLIENT_SECRET' $client.client_secret; $current['GOOGLE_CLIENT_SECRET'] = $client.client_secret; $hasClientSecret = $true }
          $imported = $true
          Write-Host 'Credenciais Google importadas do JSON.' -ForegroundColor Green
        }
      } catch {
        Write-Host 'Nao consegui ler o JSON. Vou pedir manualmente.' -ForegroundColor Yellow
      }
    }
  }
  if (-not $imported) {
    if (-not $hasClientId) {
      $value = Read-Host 'GOOGLE_CLIENT_ID'
      if ($value) { Append-EnvLine 'GOOGLE_CLIENT_ID' $value.Trim(); $current['GOOGLE_CLIENT_ID'] = $value.Trim() }
    }
    if (-not $hasClientSecret) {
      $value = Read-SecretText 'GOOGLE_CLIENT_SECRET (oculto)'
      if ($value) { Append-EnvLine 'GOOGLE_CLIENT_SECRET' $value.Trim(); $current['GOOGLE_CLIENT_SECRET'] = $value.Trim() }
    }
  }
}

# Supabase
$hasUrl = ($current.ContainsKey('NEXT_PUBLIC_SUPABASE_URL_PROD') -and $current['NEXT_PUBLIC_SUPABASE_URL_PROD']) -or
          ($current.ContainsKey('NEXT_PUBLIC_SUPABASE_URL') -and $current['NEXT_PUBLIC_SUPABASE_URL'])
$hasService = $current.ContainsKey('SUPABASE_SERVICE_ROLE_KEY') -and $current['SUPABASE_SERVICE_ROLE_KEY']

if (-not $hasUrl) {
  Write-Host "`n== Supabase ==" -ForegroundColor Cyan
  $value = Read-Host 'NEXT_PUBLIC_SUPABASE_URL_PROD (https://xxxx.supabase.co)'
  if ($value) { Append-EnvLine 'NEXT_PUBLIC_SUPABASE_URL_PROD' $value.Trim(); $current['NEXT_PUBLIC_SUPABASE_URL_PROD'] = $value.Trim(); $hasUrl = $true }
}
if (-not $hasService) {
  if ($hasUrl) { Write-Host "`n== Supabase ==" -ForegroundColor Cyan }
  $value = Read-SecretText 'SUPABASE_SERVICE_ROLE_KEY (oculto)'
  if ($value) { Append-EnvLine 'SUPABASE_SERVICE_ROLE_KEY' $value.Trim(); $current['SUPABASE_SERVICE_ROLE_KEY'] = $value.Trim(); $hasService = $true }
}

# Banco: qualquer uma das URLs serve
$dbKeys = @('DATABASE_URL', 'DIRECT_URL', 'SUPABASE_DB_URL', 'DB_URL_POOLER')
$hasDb = $false
foreach ($key in $dbKeys) {
  if ($current.ContainsKey($key) -and $current[$key]) { $hasDb = $true; break }
}
if (-not $hasDb) {
  Write-Host "`n== Banco de dados ==" -ForegroundColor Cyan
  Write-Host 'Use a connection string do Supabase (Session pooler ou conexao direta).' -ForegroundColor DarkGray
  $value = Read-SecretText 'DATABASE_URL (oculto)'
  if ($value) { Append-EnvLine 'DATABASE_URL' $value.Trim(); $current['DATABASE_URL'] = $value.Trim(); $hasDb = $true }
}

# Resumo sem valores
Write-Host "`n== Resumo ==" -ForegroundColor Cyan
$checks = [ordered]@{
  'GOOGLE_CLIENT_ID'          = ($current.ContainsKey('GOOGLE_CLIENT_ID') -and $current['GOOGLE_CLIENT_ID'])
  'GOOGLE_CLIENT_SECRET'      = ($current.ContainsKey('GOOGLE_CLIENT_SECRET') -and $current['GOOGLE_CLIENT_SECRET'])
  'SUPABASE_URL'              = $hasUrl
  'SUPABASE_SERVICE_ROLE_KEY' = $hasService
  'DATABASE_URL (ou similar)' = $hasDb
}
foreach ($name in $checks.Keys) {
  $ok = [bool]$checks[$name]
  $label = if ($ok) { 'OK' } else { 'FALTANDO' }
  $color = if ($ok) { 'Green' } else { 'Red' }
  Write-Host ("  {0,-28} {1}" -f $name, $label) -ForegroundColor $color
}

# Limpeza
if (Test-Path -LiteralPath $tmpFile) { Remove-Item -LiteralPath $tmpFile -Force }

if ($checks.Values -contains $false) {
  Write-Host "`nAinda faltam variaveis. Rode o script novamente ou edite o .env.local." -ForegroundColor Yellow
  exit 1
}

Write-Host "`nTudo pronto. Teste o agente local com:" -ForegroundColor Green
Write-Host '  node local-agent.js' -ForegroundColor Yellow
