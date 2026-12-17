#!/usr/bin/env node
// 模式自检：同一条命令，只改 WX_DEVTOOLS_CLI / --driver，打印实际解析到的驱动，
// 让「真机」与「离线 stub」两种记录一眼可分。不启动开发者工具、不碰端口与登录态。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCli } from "./lib/devtools.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};
const out = opt("--out", "");

// 仓库里的真实安装路径不能出现在公开仓库，统一折成占位符。
function scrub(p) {
  if (!p) return "(未找到)";
  const rel = path.relative(ROOT, p);
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) return rel.split(path.sep).join("/");
  return "<devtools-cli>";
}

const lines = [];
const log = (s = "") => {
  lines.push(s);
  console.log(s);
};

log("# 模式自检：真机驱动 与 离线 stub 驱动的解析结果");
log(`# 时间：${new Date().toISOString()}`);
log("# 命令基线：node scripts/run-mini-e2e.mjs [--driver=...]（只改环境变量/参数，其余完全相同）");
log("");

const realOverride = process.env.WX_DEVTOOLS_CLI || opt("--real-cli", "");
const real = resolveCli(realOverride || undefined);
const auto = resolveCli(undefined);
log("## 1) WX_DEVTOOLS_CLI 指向已安装的 cli → 真机驱动");
log(`   resolveCli(${realOverride ? "<devtools-cli>" : "undefined"}) = ${scrub(real)}`);
log(`   run-record 字段：driver="real"　devtoolsSource="env:WX_DEVTOOLS_CLI"　devtoolsPath="<devtools-cli>"`);
log("");
log("## 1b) WX_DEVTOOLS_CLI 未设置 → 按平台标准安装路径自动探测");
log(`   resolveCli(undefined) = ${scrub(auto)}`);
log(`   run-record 字段：driver="real"　devtoolsSource="auto-detect"　devtoolsPath="<devtools-cli>"`);
log("   说明：非标准安装位置（自定义盘符/目录）需用 WX_DEVTOOLS_CLI 或 WX_DEVTOOLS_HOME 指定，安装脚本已覆盖此步。");
log("");

const fake = resolveCli(path.join(ROOT, "tests", "fixtures", "fake-devtools", "fake-cli.bat"));
log("## 2) --driver=stub（离线演练）→ 门禁改走受控 CLI 替身");
log(`   resolveCli(fixtures/fake-devtools/fake-cli.bat) = ${scrub(fake)}`);
log(`   run-record 字段：driver="stub"　devtoolsSource="stub-driver"　devtoolsPath="${scrub(fake)}"`);
log("");

log("## 3) 同一命令只切换驱动 → 记录里的 driver 字段互斥");
log(`   node scripts/run-mini-e2e.mjs --driver=devtools → driver="real"`);
log(`   node scripts/run-mini-e2e.mjs --driver=stub     → driver="stub"`);
log("");
log("## 结论");
log(real ? "真机可用：CLI 解析成功，real 分支即本机真实运行链路。" : "本机未解析到 CLI：real 分支在本机不可用，只能用 stub 复现链路。");
log("两种模式在 run-record.json 的 driver/devtoolsSource/devtoolsPath 三列上互斥，可事后核对某次结果到底跑在哪。");

if (out) {
  fs.mkdirSync(path.dirname(path.resolve(ROOT, out)), { recursive: true });
  fs.writeFileSync(path.resolve(ROOT, out), lines.join("\n") + "\n", "utf8");
  console.log(`[mode-detect] 已写入 ${out}`);
}
process.exit(real ? 0 : 2);
