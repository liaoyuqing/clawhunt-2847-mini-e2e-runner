#!/usr/bin/env bash
# macOS 执行机：校验开发者工具与登录态、装依赖、注册自托管 runner（标签 mini-e2e）。
# 用法：RUNNER_TOKEN=<registration-token> ./scripts/install-runner.sh https://github.com/<owner>/<repo>
set -euo pipefail

REPO_URL="${1:-}"
RUNNER_TOKEN="${RUNNER_TOKEN:-}"
RUNNER_NAME="${RUNNER_NAME:-$(hostname)-mini-e2e}"
LABELS="${LABELS:-mini-e2e}"
AUTO_PORT="${AUTO_PORT:-9420}"
WORKDIR="${WORKDIR:-$HOME/actions-runner-mini-e2e}"
CLI="${WX_DEVTOOLS_CLI:-/Applications/wechatwebdevtools.app/Contents/MacOS/cli}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

info() { printf '[install] %s\n' "$*"; }
fail() { printf '[install] 失败：%s\n' "$*" >&2; exit 1; }

[ -n "$REPO_URL" ] || fail "缺少仓库地址：./install-runner.sh https://github.com/<owner>/<repo>"
command -v node >/dev/null || fail "未安装 Node.js（需 18 及以上）"
info "Node $(node -v)"

[ -x "$CLI" ] || fail "未找到开发者工具 CLI：$CLI（安装后用 WX_DEVTOOLS_CLI 指定）"
info "CLI：$CLI"

if ! nc -z 127.0.0.1 "$AUTO_PORT" 2>/dev/null; then
  info "自动化端口 $AUTO_PORT 未监听，以自动化模式拉起开发者工具"
  "$CLI" auto --project "$ROOT/miniprogram" --auto-port "$AUTO_PORT" || true
fi

if ! "$CLI" islogin 2>&1 | grep -q '"login" *: *true'; then
  fail "开发者工具登录态无效：先扫码登录（README 第 4 节）"
fi
info "登录态有效"

(cd "$ROOT" && npm ci)
info "工程依赖安装完成"

[ -n "$RUNNER_TOKEN" ] || fail "缺少 RUNNER_TOKEN（仓库 Settings → Actions → Runners 生成，一次性）"
mkdir -p "$WORKDIR"
cd "$WORKDIR"
if [ ! -x ./config.sh ]; then
  ARCH=$(uname -m)
  if [ "$ARCH" = "arm64" ]; then PKG="actions-runner-osx-arm64"; else PKG="actions-runner-osx-x64"; fi
  VER="${RUNNER_VERSION:-2.319.1}"
  info "下载 runner $VER（$PKG）"
  curl -fsSL -o runner.tar.gz "https://github.com/actions/runner/releases/download/v$VER/$PKG-$VER.tar.gz"
  tar xzf runner.tar.gz && rm runner.tar.gz
fi

info "注册 runner（名称 $RUNNER_NAME，标签 $LABELS）"
./config.sh --url "$REPO_URL" --token "$RUNNER_TOKEN" --name "$RUNNER_NAME" --labels "$LABELS" --unattended --replace
./svc.sh install
./svc.sh start
info "完成。请在仓库设置变量 MINI_API_BASE_TEST，并手动触发一次 mini-e2e 验证。"
