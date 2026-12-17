#!/usr/bin/env node
// 一键重跑全部取证命令并把原始 stdout/stderr 落到 docs/checks/。
// 每份日志都带命令行、时间与退出码，正文里的数字全部来自这里。
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHECK_DIR = path.join(ROOT, "docs", "checks");
fs.mkdirSync(CHECK_DIR, { recursive: true });

const baseEnv = {
  MINI_API_BASE: "https://api-test.member-space-demo.invalid/v1",
  MINI_ENV_NAME: "test",
  MINI_RUN_TAG: "run-20261210-b2",
  WX_AUTO_PORT: "9420",
  RUNNER_NAME: "demo-runner",
};

const fakeCli = path.join(ROOT, "tests", "fixtures", "fake-devtools", "fake-cli.bat");

const steps = [
  {
    name: "preflight-ok",
    label: "门禁：真实执行机",
    cmd: ["scripts/preflight.mjs", "--project", "miniprogram", "--auto-port", "9420", "--json", "artifacts/preflight.json"],
  },
  {
    name: "mode-detect",
    label: "模式自检：同一命令下 real 与 stub 的驱动解析",
    cmd: ["scripts/mode-detect.mjs", "--out", "docs/checks/mode-detect.log"],
  },
  {
    name: "e2e-run",
    label: "mini-e2e 全量：真实开发者工具 + 真实小程序",
    cmd: ["scripts/run-mini-e2e.mjs", "--project", "miniprogram", "--auto-port", "9420"],
    env: baseEnv,
  },
  {
    name: "junit-evidence",
    label: "JUnit XML 与运行记录",
    cmd: ["scripts/show-results.mjs", "--input", "artifacts/latest"],
  },
  {
    name: "negative-failure",
    label: "反向对照：故意失败仍留下截图与 JUnit 失败记录",
    cmd: ["node_modules/jest/bin/jest.js", "--config", "e2e/jest.negative.config.cjs", "--runInBand", "--ci"],
    env: { MINI_SHOT_DIR: "artifacts/negative/screenshots", ...baseEnv },
    clean: ["artifacts/negative"],
  },
  {
    name: "ac2-login-expired",
    label: "AC2 门禁：登录态失效（受控 CLI 替身，同一 preflight 代码）",
    cmd: ["scripts/preflight.mjs", "--project", "miniprogram", "--auto-port", "9420", "--no-launch"],
    env: { WX_DEVTOOLS_CLI: fakeCli, FAKE_LOGIN: "0" },
  },
  {
    name: "ac2-job-login-expired",
    label: "AC2 job：登录态失效时整条 job 失败",
    cmd: ["scripts/run-mini-e2e.mjs", "--project", "miniprogram", "--auto-port", "9420", "--no-launch", "--out", "artifacts/login-fail"],
    env: { WX_DEVTOOLS_CLI: fakeCli, FAKE_LOGIN: "0", ...baseEnv },
  },
  {
    name: "ac2-port-closed",
    label: "失败路径：服务端口未开启（端口无监听且禁止自动拉起）",
    cmd: ["scripts/preflight.mjs", "--project", "miniprogram", "--auto-port", "9431", "--no-launch"],
  },
  {
    name: "summary-passed",
    label: "夜间汇总：读当次产物",
    cmd: ["scripts/summary.mjs", "--input", "artifacts/latest"],
  },
  {
    name: "ac3-offline-summary",
    label: "AC3 汇总：执行机离线（无任何产物）",
    cmd: ["scripts/summary.mjs", "--input", "tests/fixtures/summary/offline-empty"],
  },
  {
    name: "unit-tests",
    label: "汇总判定单元测试",
    cmd: ["--test", "tests/unit"],
  },
];

let failed = 0;
for (const step of steps) {
  for (const rel of step.clean || []) {
    fs.rmSync(path.join(ROOT, rel), { recursive: true, force: true });
  }
  const at = new Date();
  const res = spawnSync(process.execPath, step.cmd, {
    cwd: ROOT,
    env: { ...process.env, ...baseEnv, ...(step.env || {}) },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const body = [
    "# " + step.label,
    "# 命令：node " + step.cmd.join(" "),
    "# 时间：" + at.toISOString(),
    "# 工作目录：仓库根",
    "# -------------------------------",
    (res.stdout || "") + (res.stderr || ""),
    "# exit=" + res.status,
    "",
  ].join("\n");
  fs.writeFileSync(path.join(CHECK_DIR, step.name + ".log"), body, "utf8");
  console.log(`[${res.status === 0 ? "ok" : "exit " + res.status}] ${step.name}`);
  if (res.status !== 0 && !["negative-failure", "ac2-login-expired", "ac2-job-login-expired", "ac2-port-closed", "ac3-offline-summary"].includes(step.name)) {
    failed += 1;
  }
}

// 把当次真实产物整理进 docs/evidence/，供匿名评审直接读取
const ev = path.join(ROOT, "docs", "evidence");
fs.mkdirSync(ev, { recursive: true });
for (const rel of ["junit.xml", "run-record.json", "preflight.json", "jest.log"]) {
  const src = path.join(ROOT, "artifacts", "latest", rel);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(ev, rel));
}
const shotDir = path.join(ROOT, "artifacts", "negative", "screenshots");
if (fs.existsSync(shotDir)) {
  fs.mkdirSync(path.join(ev, "screenshots"), { recursive: true });
  for (const s of fs.readdirSync(shotDir).filter((x) => x.endsWith(".png"))) {
    fs.copyFileSync(path.join(shotDir, s), path.join(ev, "screenshots", s));
  }
}

console.log(failed ? `完成，但有 ${failed} 个非预期失败` : "完成：全部取证命令按预期退出");
process.exit(failed ? 1 : 0);
