# One-command local Kubernetes deploy for the TikTok bot (Windows / PowerShell).
# Builds the image, loads it into your local cluster (context auto-detected),
# and installs/upgrades the Helm release. Reads BOT_TOKEN from .env or $env:BOT_TOKEN.
#
# Override defaults via env vars: RELEASE, NAMESPACE, IMAGE_REPO, IMAGE_TAG.

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir   = Split-Path -Parent $ScriptDir
$ChartDir  = Join-Path $ScriptDir 'helm\tiktok-bot'

function Get-Var($name, $default) {
  $v = [Environment]::GetEnvironmentVariable($name)
  if ($v) { $v } else { $default }
}
$Release   = Get-Var 'RELEASE'   'tiktok-bot'
$Namespace = Get-Var 'NAMESPACE' 'default'
$ImageRepo = Get-Var 'IMAGE_REPO' 'tiktok-bot'
$ImageTag  = Get-Var 'IMAGE_TAG'  'local'
$Image     = "${ImageRepo}:${ImageTag}"

function Need($cmd) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    throw "'$cmd' is required but not found in PATH."
  }
}
function Invoke-Checked($desc) {
  if ($LASTEXITCODE -ne 0) { throw "$desc failed (exit $LASTEXITCODE)." }
}

Need docker; Need kubectl; Need helm

# --- Resolve BOT_TOKEN (env wins, else .env) ---
$BotToken = $env:BOT_TOKEN
if (-not $BotToken) {
  $envFile = Join-Path $RootDir '.env'
  if (Test-Path $envFile) {
    $line = Select-String -Path $envFile -Pattern '^BOT_TOKEN=' | Select-Object -First 1
    if ($line) { $BotToken = ($line.Line -replace '^BOT_TOKEN=', '').Trim() }
  }
}
if (-not $BotToken) {
  throw "BOT_TOKEN not set. Put it in .env or run: `$env:BOT_TOKEN='...'; .\deploy\deploy.ps1"
}

# --- Build ---
Write-Host "==> Building image $Image"
docker build -t $Image $RootDir
Invoke-Checked 'docker build'

# --- Load image into the local cluster (auto-detect) ---
$Ctx = (kubectl config current-context).Trim()
Write-Host "==> Kube context: $Ctx"
switch -Wildcard ($Ctx) {
  'docker-desktop'     { Write-Host "==> Docker Desktop shares the Docker daemon; no image load needed." }
  'docker-for-desktop' { Write-Host "==> Docker Desktop shares the Docker daemon; no image load needed." }
  'minikube'           { Need minikube; minikube image load $Image; Invoke-Checked 'minikube image load' }
  'kind-*'             { Need kind; kind load docker-image $Image --name ($Ctx -replace '^kind-',''); Invoke-Checked 'kind load' }
  'k3d-*'              { Need k3d;  k3d image import $Image -c ($Ctx -replace '^k3d-',''); Invoke-Checked 'k3d image import' }
  default              { Write-Warning "Unknown context '$Ctx' — assuming the image is reachable (e.g. a registry)." }
}

# --- Deploy ---
Write-Host "==> helm upgrade --install $Release"
helm upgrade --install $Release $ChartDir `
  --namespace $Namespace --create-namespace `
  --set image.repository=$ImageRepo `
  --set image.tag=$ImageTag `
  --set-string botToken=$BotToken `
  --wait --timeout 120s
Invoke-Checked 'helm upgrade'

Write-Host "==> Done. Logs: kubectl -n $Namespace logs -f deploy/$Release"
