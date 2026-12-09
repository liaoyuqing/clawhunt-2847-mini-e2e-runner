#!/usr/bin/env node
// mini-e2e job 主链路：门禁 → 构建注入 → Jest（产出 JUnit XML 与失败截图）→ 运行记录。
// 退出码沿用链路结果：0 通过；门禁失败 3/4/5；用例失败 1。
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};
const flag = (name) => argv.includes(name);

const project = path.resolve(ROOT, opt("--project", "miniprogram"));
const autoPort = opt("--auto-port", process.env.WX_AUTO_PORT || "9421");
const outDir = path.resolve(ROOT, opt("--out", "artifacts/latest"));
const artifacts = path.join(ROOT, "artifacts");
const noLaunch = flag("--no-launch") || process.env.WX_ALLOW_LAUNCH === "0";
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
const gate = run(gateArgs);
process.stdout.write(gate.stdout);
process.stderr.write(gate.stderr);
let preflight = null;
try {
  preflight = JSON.parse(fs.readFileSync(path.join(outDir, "preflight.json"), "utf8"));
} catch {
  preflight = { ok: false, reason: "预检未产出结果" };
}
record.gate = preflight;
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

// 3) Jest：真实驱动开发者工具跑全部小程序用例
const jestBin = path.join(ROOT, "node_modules", "jest", "bin", "jest.js");
const jestLog = path.join(outDir, "jest.log");
const jestRes = spawnSync(
  process.execPath,
  [jestBin, "--config", "e2e/jest.config.cjs", "--runInBand", "--ci"],
  {
    cwd: ROOT,
    env: {
      ...process.env,
      WX_AUTO_PORT: autoPort,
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

// 4) 汇总 JUnit XML
const junitPath = path.join(artifacts, "junit.xml");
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
