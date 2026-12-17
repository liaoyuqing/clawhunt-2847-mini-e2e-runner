<#
.SYNOPSIS
  在 Windows 执行机上准备小程序自动化环境，并把机器注册为自托管 runner（标签 mini-e2e）。

.DESCRIPTION
  依次完成：依赖检查 → 定位微信开发者工具 CLI → 校验服务端口与登录态 → 安装 npm 依赖
  → 注册并安装 GitHub Actions runner 服务。脚本可重复执行（已注册时用 --replace 覆盖）。

.PARAMETER RepoUrl
  仓库地址，例如 https://github.com/<owner>/<repo>。

.PARAMETER DevtoolsHome
  开发者工具安装目录；不给则按常见路径探测，也可用环境变量 WX_DEVTOOLS_CLI 指定 cli.bat。

.EXAMPLE
  $env:RUNNER_TOKEN = "<registration-token>"
  powershell -ExecutionPolicy Bypass -File scripts/install-runner.ps1 -RepoUrl https://github.com/<owner>/<repo>
#>
param(
  [Parameter(Mandatory = $true)][string]$RepoUrl,
  [string]$RunnerName = "$env:COMPUTERNAME-mini-e2e",
  [string]$Labels = "mini-e2e",
  [string]$DevtoolsHome = "",
  [int]$AutoPort = 9420,
  [int]$IdePort = 0,
  [string]$WorkDir = "",
  [string]$RunnerVersion = "2.319.1"
)

$ErrorActionPreference = "Stop"
if (-not $WorkDir) { $WorkDir = Join-Path $env:SystemDrive "actions-runner-mini-e2e" }
$root = Split-Path -Parent $PSScriptRoot
function Info($m) { Write-Host "[install] $m" -ForegroundColor Cyan }
function Fail($m) { Write-Host "[install] 失败：$m" -ForegroundColor Red; exit 1 }

# 1) 基础依赖
Info "检查 Node.js"
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Fail "未找到 Node.js，请先安装 Node 18 及以上版本" }
$nodeMajor = [int]((& node -v).TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 18) { Fail "Node 版本过低，需要 18 及以上" }
Info "Node 主版本 $nodeMajor"

# 2) 开发者工具 CLI
Info "定位微信开发者工具 CLI"
$candidates = @()
if ($DevtoolsHome) { $candidates += (Join-Path $DevtoolsHome "cli.bat") }
if ($env:WX_DEVTOOLS_CLI) { $candidates += $env:WX_DEVTOOLS_CLI }
$pf86 = [Environment]::GetEnvironmentVariable("ProgramFiles(x86)")
foreach ($base in @($env:ProgramFiles, $pf86, $env:LOCALAPPDATA)) {
  if ($base) { $candidates += (Join-Path $base "Tencent\微信web开发者工具\cli.bat") }
}
$cli = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $cli) {
  Fail "未找到 cli.bat。安装开发者工具后用 -DevtoolsHome 指定安装目录，或设置环境变量 WX_DEVTOOLS_CLI"
}
Info "CLI：$cli"

# 3) 服务端口与登录态
Info "检查自动化端口 $AutoPort 与登录态"
$listening = $false
try {
  $probe = New-Object System.Net.Sockets.TcpClient
  $probe.Connect("127.0.0.1", $AutoPort)
  $probe.Close()
  $listening = $true
} catch { $listening = $false }
if (-not $listening) {
  Info "自动化端口未监听，以自动化模式拉起开发者工具"
  & $cli auto --project (Join-Path $root "miniprogram") --auto-port $AutoPort
}
$isloginArgs = @("islogin")
if ($IdePort -gt 0) { $isloginArgs += @("--port", "$IdePort") }
$loginOut = (& $cli @isloginArgs 2>&1 | Out-String)
if ($loginOut -notmatch '"login"\s*:\s*true') {
  Write-Host $loginOut
  Fail "开发者工具登录态无效：在开发者工具窗口扫码登录后重跑本脚本（README 第 4 节）"
}
Info "登录态有效"

# 4) 工程依赖
Info "安装工程依赖（npm ci）"
Push-Location $root
& npm ci
if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "npm ci 失败" }
Pop-Location

# 5) 注册自托管 runner
if (-not $env:RUNNER_TOKEN) {
  Fail "缺少注册令牌：仓库 Settings → Actions → Runners 生成后设置环境变量 RUNNER_TOKEN（只在本进程内使用，不落盘）"
}
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
Push-Location $WorkDir
if (-not (Test-Path "config.cmd")) {
  $zip = "actions-runner-win-x64-$RunnerVersion.zip"
  Info "下载 runner $RunnerVersion"
  Invoke-WebRequest -Uri "https://github.com/actions/runner/releases/download/v$RunnerVersion/$zip" -OutFile $zip
  Expand-Archive -Path $zip -DestinationPath . -Force
  Remove-Item $zip
}
Info "注册 runner（名称 $RunnerName，标签 $Labels）"
& .\config.cmd --url $RepoUrl --token $env:RUNNER_TOKEN --name $RunnerName --labels $Labels --unattended --replace
if ($LASTEXITCODE -ne 0) { Pop-Location; Fail "runner 注册失败（令牌过期或权限不足）" }

Info "安装为 Windows 服务并启动"
& .\svc.cmd install
& .\svc.cmd start
Pop-Location

Write-Host ""
Info "完成。后续步骤："
Info "  1) 仓库 Settings → Variables 设 MINI_API_BASE_TEST 为测试环境接口地址"
Info "  2) 在 Actions 手动触发一次 mini-e2e 验证"
Info "  3) 单独排查门禁：node scripts/preflight.mjs --project miniprogram"
