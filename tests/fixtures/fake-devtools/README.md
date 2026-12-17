# 受控 CLI 替身（仅用于失败路径取证）

`fake-cli.bat` 只实现 `islogin` 与 `auto` 两个子命令，用来在**不登出物理开发者工具账号**的前提下，
复现「登录态失效」时 `scripts/preflight.mjs` 的判定与退出码。

用法（在仓库根目录）：

```powershell
$env:WX_DEVTOOLS_CLI = "$PWD\tests\fixtures\fake-devtools\fake-cli.bat"
$env:FAKE_LOGIN = "0"     # 置 1 则返回 login=true
node scripts/preflight.mjs --project miniprogram --auto-port 9420 --no-launch
```

它不会启动开发者工具、不写任何端口文件；除这两个子命令外的调用一律退出码 1。
