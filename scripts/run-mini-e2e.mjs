#!/usr/bin/env node
// mini-e2e job 主链路：门禁 → 构建注入 → Jest（产出 JUnit XML 与失败截图）→ 运行记录。
// 退出码沿用链路结果：0 通过；门禁失败 3/4/5；用例失败 1。
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// 同时接受 --driver=stub 与 --driver stub 两种写法，避免 CI 里写法不同导致接缝失效。
const argv = process.argv.slice(2).flatMap((a) => {
  if (!a.startsWith("--") || !a.includes("=")) return [a];
  const i = a.indexOf("=");
  return [a.slice(0, i), a.slice(i + 1)];
});
const opt = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};
const flag = (name) => argv.includes(name);

// 项目路径：--project 优先，其次 WX_PROJECT_PATH（CI 变量），默认仓库内的最小演示工程。
const project = path.resolve(ROOT, opt("--project", process.env.WX_PROJECT_PATH || "miniprogram"));
const autoPort = opt("--auto-port", process.env.WX_AUTO_PORT || "9420");
// 驱动层接缝：--driver=devtools（默认）用真开发者工具；--driver=stub 只替换「启动开发者工具 + automator.connect」，
// 其余（门禁、注入、Jest 断言、JUnit、失败截图、run-record、summary）全是同一份生产代码。--mock 是它的旧别名。
const driver = opt("--driver", process.env.MINI_DRIVER || (flag("--mock") ? "stub" : "devtools"));
if (!["devtools", "stub"].includes(driver)) {
  console.error(`[mini-e2e] 未知驱动：${driver}（可选 devtools / stub）`);
  process.exit(2);
}
const stubDriver = driver === "stub";
const outDir = path.resolve(ROOT, opt("--out", stubDriver ? "artifacts/offline" : "artifacts/latest"));
const artifacts = path.join(ROOT, "artifacts");
const noLaunch = flag("--no-launch") || process.env.WX_ALLOW_LAUNCH === "0";
const stubCli = path.join(ROOT, "tests", "fixtures", "fake-devtools", "fake-cli.bat");
if (stubDriver && !process.env.WX_DEVTOOLS_CLI && fs.existsSync(stubCli)) process.env.WX_DEVTOOLS_CLI = stubCli;
const startedAt = new Date();

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(artifacts, { recursive: true });

const record = {
  suite: "mini-e2e",
  runner: process.env.RUNNER_NAME || os.hostname(),
  labels: process.env.RUNNER_LABELS || "mini-e2e",
  autoPort: Number(autoPort),
  project: path.relative(ROOT, project),
  startedAt: startedAt.toISOString(),
  finishedAt: null,
  durationSeconds: 0,
  status: "running",
  mode: stubDriver ? "offline-stub" : "real-devtools",
  driver: stubDriver ? "stub" : "real",
  projectPath: opt("--project", process.env.WX_PROJECT_PATH || "miniprogram"),
  devtoolsPath: stubDriver ? "tests/fixtures/fake-devtools/fake-cli.bat" : "<devtools-cli>",
  devtoolsSource: stubDriver ? "stub-driver" : process.env.WX_DEVTOOLS_CLI ? "env:WX_DEVTOOLS_CLI" : "auto-detect",
  cliVersion: null,
  gate: null,
  injection: null,
  jest: null,
  reason: "",
};

function writeRecord(extra = {}) {
  Object.assign(record, extra);
  record.finishedAt = new Date().toISOString();
  record.durationSeconds = Number(((Date.now() - startedAt.getTime()) / 1000).toFixed(1));
  fs.writeFileSync(path.join(outDir, "run-record.json"), JSON.stringify(record, null, 2) + "\n", "utf8");
}

function run(args, extraEnv = {}) {
  const res = spawnSync(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...extraEnv },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: res.status, stdout: res.stdout || "", stderr: res.stderr || "" };
}

// 1) 门禁：CLI / 端口 / 登录态
const gateArgs = ["scripts/preflight.mjs", "--project", project, "--auto-port", autoPort, "--json", path.join(outDir, "preflight.json")];
if (noLaunch) gateArgs.push("--no-launch");
if (stubDriver) gateArgs.push("--skip-port-probe");
const gate = run(gateArgs);
process.stdout.write(gate.stdout);
process.stderr.write(gate.stderr);
let preflight = null;
try {
  preflight = JSON.parse(fs.readFileSync(path.join(outDir, "preflight.json"), "utf8"));
} catch {
  preflight = { ok: false, reason: "预检未产出结果" };
}
// 运行记录会作为产物进公开仓库与 CI artifact，绝对路径一律折成占位符。
record.gate = {
  ...preflight,
  project: preflight.project ? path.relative(ROOT, preflight.project).split(path.sep).join("/") : "miniprogram",
  projectRaw: undefined,
  cli: stubDriver ? "tests/fixtures/fake-devtools/fake-cli.bat" : "<devtools-cli>",
};
// CLI 版本仅用于区分模式，取不到就留空，不影响判定。
if (!stubDriver) {
  const v = spawnSync(preflight.cli || process.env.WX_DEVTOOLS_CLI || "", ["--version"], { encoding: "utf8", timeout: 15000, shell: true });
  const m = /\d+\.\d+\.\d+/.exec((v.stdout || "") + (v.stderr || ""));
  if (m) record.cliVersion = m[0];
}
if (gate.code !== 0 || !preflight.ok) {
  const reason = preflight.reason || "门禁未通过";
  writeRecord({ status: "blocked", exitCode: gate.code || 4, reason });
  console.error(`[mini-e2e] 门禁失败 exit=${gate.code || 4}：${reason}`);
  process.exit(gate.code || 4);
}

// 2) 构建注入：测试环境接口地址只从环境变量来，不改业务源码
const inject = run(["scripts/inject-env.mjs"]);
process.stdout.write(inject.stdout);
process.stderr.write(inject.stderr);
if (inject.code !== 0) {
  writeRecord({ status: "blocked", exitCode: 2, reason: "构建注入失败：" + inject.stderr.trim() });
  console.error("[mini-e2e] 构建注入失败");
  process.exit(2);
}
const envFile = fs.readFileSync(path.join(project, "config", "env.js"), "utf8");
const pick = (key) => (new RegExp(key + ':\\s*"([^"]*)"').exec(envFile) || [])[1];
record.injection = { envName: pick("envName"), apiBase: pick("apiBase"), runTag: pick("runTag") };

// 3) Jest：真实驱动开发者工具跑全部小程序用例；--mock 时唯一差别是 automator 换受控替身
const jestBin = path.join(ROOT, "node_modules", "jest", "bin", "jest.js");
const jestConfig = stubDriver ? "e2e/jest.stub.config.cjs" : "e2e/jest.config.cjs";
const jestLog = path.join(outDir, "jest.log");
const jestRes = spawnSync(
  process.execPath,
  [jestBin, "--config", jestConfig, "--runInBand", "--ci"],
  {
    cwd: ROOT,
    env: {
      ...process.env,
      WX_AUTO_PORT: autoPort,
      MINI_DRIVER: driver,
      MINI_EXPECT_ENV_NAME: record.injection.envName,
      MINI_EXPECT_API_BASE: record.injection.apiBase,
      MINI_EXPECT_RUN_TAG: record.injection.runTag,
    },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  },
);
fs.writeFileSync(jestLog, (jestRes.stdout || "") + (jestRes.stderr || ""), "utf8");
process.stdout.write(jestRes.stdout || "");

// 3.1) stub 驱动下补一张取证截图：走的是同一份 automator 替身与同一段 PNG 写盘逻辑，
// 证明「截图」这条产物在离线环境同样可复现，而不是只有真实执行机才拿得到。
let stubShot = null;
if (stubDriver) {
  const shotDir = path.join(outDir, "screenshots");
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = run(["scripts/stub-evidence.mjs", "--out", path.join(shotDir, "member-card.png"), "--route", "/pages/member/member"]);
  process.stdout.write(shot.stdout);
  process.stderr.write(shot.stderr);
  const file = path.join(shotDir, "member-card.png");
  if (fs.existsSync(file)) stubShot = { file: path.relative(ROOT, file), bytes: fs.statSync(file).size };
}

// 4) 汇总 JUnit XML
const junitPath = path.join(artifacts, stubDriver ? "offline" : "", "junit.xml");
let junit = { tests: 0, failures: 0, errors: 0, skipped: 0, time: 0 };
if (fs.existsSync(junitPath)) {
  const xml = fs.readFileSync(junitPath, "utf8");
  const attr = (name) => {
    const m = new RegExp(name + '="([^"]*)"').exec(xml);
    return m ? Number(m[1]) : 0;
  };
  junit = { tests: attr("tests"), failures: attr("failures"), errors: attr("errors"), skipped: attr("skipped"), time: attr("time") };
  fs.copyFileSync(junitPath, path.join(outDir, "junit.xml"));
}

const shotsDir = path.join(artifacts, "screenshots");
const shots = fs.existsSync(shotsDir) ? fs.readdirSync(shotsDir).filter((f) => f.endsWith(".png")) : [];
if (shots.length) {
  fs.mkdirSync(path.join(outDir, "screenshots"), { recursive: true });
  for (const s of shots) fs.copyFileSync(path.join(shotsDir, s), path.join(outDir, "screenshots", s));
}
fs.copyFileSync(jestLog, path.join(outDir, "jest.log"));

const failed = jestRes.status !== 0;
record.jest = { exitCode: jestRes.status, ...junit, screenshots: shots.length };
if (stubShot) record.evidenceScreenshot = stubShot;
writeRecord({
  status: failed ? "failed" : "passed",
  exitCode: jestRes.status,
  reason: failed ? "Jest 用例未全部通过" : "",
  commit: (process.env.GITHUB_SHA || "").slice(0, 7) || null,
});

console.log(
  `[mini-e2e] ${failed ? "FAIL" : "PASS"} 用例=${junit.tests} 失败=${junit.failures} 跳过=${junit.skipped} 截图=${shots.length} exit=${jestRes.status}`,
);
console.log(`[mini-e2e] JUnit XML：${path.relative(ROOT, path.join(outDir, "junit.xml"))}`);
process.exit(jestRes.status === 0 ? 0 : 1);
