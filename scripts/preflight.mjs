#!/usr/bin/env node
// 执行机门禁：CLI 是否可用 → 自动化/服务端口是否监听 → 登录态是否有效。
// 退出码：0 通过；2 参数错误；3 未找到 CLI；4 端口未开启；5 登录态失效。
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_AUTO_PORT, parseLogin, probePort, readServicePort, resolveCli, runCli, tail } from "./lib/devtools.mjs";

const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};
const flag = (name) => argv.includes(name);

const project = path.resolve(opt("--project", "miniprogram"));
const autoPort = Number(opt("--auto-port", process.env.WX_AUTO_PORT || DEFAULT_AUTO_PORT));
const cliOverride = opt("--cli", process.env.WX_DEVTOOLS_CLI);
const noLaunch = flag("--no-launch") || process.env.WX_ALLOW_LAUNCH === "0";
const jsonPath = opt("--json", "");

const result = {
  ok: false,
  checkedAt: new Date().toISOString(),
  project,
  autoPort,
  servicePort: null,
  cli: null,
  launchAttempted: false,
  login: null,
  code: 0,
  reason: "",
  detail: "",
};

function finish(code, reason, detail = "") {
  result.code = code;
  result.ok = code === 0;
  result.reason = reason;
  result.detail = detail;
  if (jsonPath) {
    fs.mkdirSync(path.dirname(path.resolve(jsonPath)), { recursive: true });
    fs.writeFileSync(path.resolve(jsonPath), JSON.stringify(result, null, 2) + "\n", "utf8");
  }
  const tag = code === 0 ? "PASS" : "FAIL";
  console.log(`[preflight] ${tag} exit=${code} ${reason}`);
  if (detail) console.log(`[preflight] 详情：${detail}`);
  console.log("[preflight] " + JSON.stringify(result));
  process.exit(code);
}

// 1) CLI
const cli = resolveCli(cliOverride);
if (!cli) {
  finish(3, "未找到微信开发者工具 CLI", `检查过 WX_DEVTOOLS_CLI / WX_DEVTOOLS_HOME / 平台默认安装路径；请先运行 scripts/install-runner.*`);
}
result.cli = cli;
result.servicePort = readServicePort();

// 2) 端口：自动化端口已监听则不重复启动；未监听时按策略拉起开发者工具
// --skip-port-probe 只给离线复现用（没有开发者工具进程时端口必然不通），此时端口一项记为 skipped，
// 登录态仍以 CLI 的明确返回为准，不放松。
const skipPortProbe = flag("--skip-port-probe") || process.env.WX_SKIP_PORT_PROBE === "1";
let autoOpen = skipPortProbe ? true : await probePort("127.0.0.1", autoPort);
result.portProbe = skipPortProbe ? "skipped" : "tcp";
if (!autoOpen) {
  if (noLaunch) {
    finish(4, `微信开发者工具服务端口未开启（自动化端口 ${autoPort} 未监听，且本次禁止自动拉起）`,
      "在 IDE「设置 → 安全设置」开启服务端口，或允许 job 以 cli auto 拉起开发者工具");
  }
  result.launchAttempted = true;
  const launched = await runCli(cli, ["auto", "--project", project, "--auto-port", String(autoPort)], 180000);
  result.launchExit = launched.code;
  autoOpen = await probePort("127.0.0.1", autoPort);
  if (!autoOpen) {
    const why = launched.timedOut ? "cli auto 超时" : `cli auto 退出码 ${launched.code}`;
    finish(4, `微信开发者工具服务端口未开启（自动化端口 ${autoPort} 未监听；${why}）`, tail(launched.text));
  }
}

// 3) 登录态：必须以 CLI 的明确返回为准，解析不到也按失效处理（不静默放行）
const port = result.servicePort ? ["--port", String(result.servicePort)] : [];
const loginRun = await runCli(cli, ["islogin", ...port], 90000);
const login = parseLogin(loginRun.text);
result.login = login;
if (login !== true) {
  const why = login === false ? "cli islogin 返回 login=false" : "cli islogin 未返回可解析结果";
  finish(5, `微信开发者工具登录态失效（${why}）`, `请重新扫码登录后重跑；${tail(loginRun.text)}`);
}

finish(0, "执行机就绪：CLI 可用、端口监听、登录态有效");
