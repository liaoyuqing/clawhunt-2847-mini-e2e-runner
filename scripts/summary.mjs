#!/usr/bin/env node
// 夜间汇总：读 mini-e2e 的结果产物，判定 通过 / 失败 / 需重跑 / 未执行。
// 判定顺序（任何一步命中即停，避免把失败或过期结果说成通过）：
//   1) 完全没有产物            → 未执行（exit 2）
//   2) 有运行记录但 job 失败/门禁拦下 → 失败（exit 1，与多久之前无关）
//   3) 最后一次是 passed 但已过期   → 需重跑（exit 1，不写「通过」）
//   4) 26 小时内 passed 且用例全过  → 通过（exit 0）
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
let ageHours = null;

let junitCases = null;
if (junitXml) {
  const attr = (name) => {
    const m = new RegExp(name + '="([^"]*)"').exec(junitXml);
    return m ? Number(m[1]) : 0;
  };
  junitCases = { tests: attr("tests"), failures: attr("failures") + attr("errors"), skipped: attr("skipped"), time: attr("time") };
}

if (!record && !junitXml) {
  reason = "无运行记录（执行机离线或 mini-e2e job 未产出产物）";
} else if (!record) {
  status = "FAILED";
  cases = { tests: junitCases.tests, failures: junitCases.failures, skipped: junitCases.skipped };
  reason = "缺少 run-record.json（结果不完整，无法确认执行状态）";
} else {
  const finished = record.finishedAt || record.startedAt || "";
  if (!Number.isNaN(Date.parse(finished)) && finished) ageHours = (Date.now() - Date.parse(finished)) / 36e5;
  const stale = ageHours !== null && ageHours > maxAgeHours;
  cases = junitCases
    ? { tests: junitCases.tests, failures: junitCases.failures, skipped: junitCases.skipped }
    : { tests: record?.jest?.tests || 0, failures: record?.jest?.failures || 0, skipped: record?.jest?.skipped || 0 };
  duration = (junitCases && junitCases.time) || record.durationSeconds || 0;
  const ageNote = stale ? `（记录产生于 ${ageHours.toFixed(1)} 小时前）` : "";
  if (record.status === "blocked") {
    status = "FAILED";
    reason = "门禁失败：" + (record.reason || "未知原因") + ageNote;
  } else if (record.status === "failed" || cases.failures > 0) {
    status = "FAILED";
    const why = cases.failures > 0 ? `${cases.failures} 条用例失败` : `Jest 退出码 ${record.jest?.exitCode ?? "非 0"}`;
    reason = why + (record.reason ? `；${record.reason}` : "") + ageNote;
  } else if (record.status === "passed") {
    if (!junitCases || cases.tests === 0) {
      status = "FAILED";
      reason = "缺少 JUnit XML 或用例数为 0（结果不完整）" + ageNote;
    } else if (stale) {
      status = "STALE";
      reason = `最近一次结果已过期（${ageHours.toFixed(1)} 小时前，阈值 ${maxAgeHours} 小时），需重跑夜间任务`;
    } else {
      status = "PASSED";
      reason = "";
    }
  } else {
    status = "FAILED";
    reason = `运行记录状态未知：${record.status ?? "空"}` + ageNote;
  }
}

const label = { PASSED: "通过", FAILED: "失败", STALE: "需重跑", NOT_EXECUTED: "未执行" }[status];
const detail = status === "PASSED" ? "全部用例通过" : reason;

const md = [
  "### 夜间汇总 · 小程序 e2e",
  "",
  "| 套件 | 状态 | 用例 | 失败 | 跳过 | 耗时 | 说明 |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  `| 小程序 e2e（mini-e2e） | **${label}** | ${cases.tests || 0} | ${cases.failures || 0} | ${cases.skipped || 0} | ${duration ? Number(duration).toFixed(1) + "s" : "-"} | ${detail} |`,
  "",
  `判定时间：${new Date().toISOString()}　输入目录：${path.relative(process.cwd(), input) || "."}` + (ageHours !== null ? `　记录年龄：${ageHours.toFixed(1)}h` : ""),
  status === "NOT_EXECUTED" ? "\n> 说明：本行「未执行」表示执行机没有产出结果，不代表通过。" : "",
  status === "STALE" ? "\n> 说明：本行「需重跑」表示最近一次结果已过有效期，不能代表当前状态。" : "",
].join("\n");

console.log(md);
if (markdownOut) fs.writeFileSync(path.resolve(markdownOut), md + "\n", "utf8");
if (githubSummary) fs.appendFileSync(githubSummary, md + "\n", "utf8");
if (jsonOut) {
  fs.writeFileSync(
    path.resolve(jsonOut),
    JSON.stringify({ suite: "mini-e2e", status, label, reason: detail, cases, durationSeconds: duration, ageHours, record }, null, 2) + "\n",
    "utf8",
  );
}
process.exit(status === "PASSED" ? 0 : status === "NOT_EXECUTED" ? 2 : 1);
