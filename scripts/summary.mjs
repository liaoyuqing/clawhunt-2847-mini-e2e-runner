#!/usr/bin/env node
// 夜间汇总：读 mini-e2e 的结果产物，判定 通过 / 失败 / 未执行。
// 关键约束：没有产物（执行机离线、job 未跑）或产物过期 → 必须是「未执行」，绝不能算通过。
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};

const input = path.resolve(opt("--input", "artifacts/latest"));
const maxAgeHours = Number(opt("--max-age-hours", "26"));
const markdownOut = opt("--markdown", "");
const jsonOut = opt("--json", "");
const githubSummary = opt("--github-summary", "");

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

const record = readJson(path.join(input, "run-record.json"));
const junitXml = (() => {
  try {
    return fs.readFileSync(path.join(input, "junit.xml"), "utf8");
  } catch {
    return "";
  }
})();

let status = "NOT_EXECUTED";
let reason = "";
let cases = { tests: 0, failures: 0, skipped: 0 };
let duration = 0;

if (!record) {
  reason = "无运行记录（执行机离线或 mini-e2e job 未产出产物）";
} else if (!Number.isNaN(Date.parse(record.finishedAt || "")) && (Date.now() - Date.parse(record.finishedAt)) / 36e5 > maxAgeHours) {
  reason = `运行记录已过期（超过 ${maxAgeHours} 小时）`;
} else if (record.status === "blocked") {
  status = "FAILED";
  reason = "门禁失败：" + (record.reason || "未知原因");
} else if (!junitXml) {
  reason = "无 JUnit XML（用例结果缺失）";
} else {
  const attr = (name) => {
    const m = new RegExp(name + '="([^"]*)"').exec(junitXml);
    return m ? Number(m[1]) : 0;
  };
  cases = { tests: attr("tests"), failures: attr("failures") + attr("errors"), skipped: attr("skipped") };
  duration = Number(attr("time")) || record.durationSeconds || 0;
  if (record.status === "passed" && cases.failures === 0 && cases.tests > 0) {
    status = "PASSED";
    reason = "";
  } else {
    status = "FAILED";
    reason = cases.failures > 0 ? `${cases.failures} 条用例失败` : "Jest 退出码非 0";
  }
}

const label = { PASSED: "通过", FAILED: "失败", NOT_EXECUTED: "未执行" }[status];
const detail = status === "NOT_EXECUTED" ? reason : reason || "全部用例通过";

const md = [
  "### 夜间汇总 · 小程序 e2e",
  "",
  "| 套件 | 状态 | 用例 | 失败 | 跳过 | 耗时 | 说明 |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  `| 小程序 e2e（mini-e2e） | **${label}** | ${cases.tests || 0} | ${cases.failures || 0} | ${cases.skipped || 0} | ${duration ? duration.toFixed(1) + "s" : "-"} | ${detail} |`,
  "",
  `判定时间：${new Date().toISOString()}　输入目录：${path.relative(process.cwd(), input) || "."}`,
  status === "NOT_EXECUTED" ? "\n> 说明：本行「未执行」表示执行机没有产出结果，不代表通过。" : "",
].join("\n");

console.log(md);
if (markdownOut) fs.writeFileSync(path.resolve(markdownOut), md + "\n", "utf8");
if (githubSummary) fs.appendFileSync(githubSummary, md + "\n", "utf8");
if (jsonOut) {
  fs.writeFileSync(
    path.resolve(jsonOut),
    JSON.stringify({ suite: "mini-e2e", status, label, reason: detail, cases, durationSeconds: duration, record }, null, 2) + "\n",
    "utf8",
  );
}
process.exit(status === "PASSED" ? 0 : status === "FAILED" ? 1 : 2);
