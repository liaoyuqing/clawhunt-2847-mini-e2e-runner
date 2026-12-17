#!/usr/bin/env node
// 受控的开发者工具 CLI 替身：只用于演示门禁在「登录态失效」时的行为。
// 真实环境绝不登出物理账号，这里用同一套 preflight 代码 + 不同的 islogin 返回值复现。
const args = process.argv.slice(2);

if (args.includes("islogin")) {
  const login = process.env.FAKE_LOGIN === "1";
  process.stdout.write("\n{" + '"login":' + login + "}\n");
  process.stderr.write("- initialize\n√ islogin\n");
  process.exit(0);
}

if (args[0] === "auto") {
  const i = args.indexOf("--auto-port");
  const autoPort = Number(i >= 0 ? args[i + 1] : process.env.WX_AUTO_PORT) || 9420;
  process.stdout.write(JSON.stringify({ autoPort, requestedAutoPort: autoPort }) + "\n");
  process.stderr.write("√ auto\n");
  process.exit(0);
}

process.stderr.write("fake-cli: 未实现的子命令 " + args.join(" ") + "\n");
process.exit(1);
