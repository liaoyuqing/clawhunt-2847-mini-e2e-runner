#!/usr/bin/env node
// 把 JUnit XML 与运行记录打印成文本证据（正文引用的数字就出自这里）。
import fs from "node:fs";
import path from "node:path";

const i = process.argv.indexOf("--input");
const input = path.resolve(i >= 0 ? process.argv[i + 1] : "artifacts/latest");

const record = JSON.parse(fs.readFileSync(path.join(input, "run-record.json"), "utf8"));
const xml = fs.readFileSync(path.join(input, "junit.xml"), "utf8");
const all = (name) => [...xml.matchAll(new RegExp(name + '="([^"]*)"', "g"))].map((m) => m[1]);

console.log("run-record.json");
console.log("  status      =", record.status);
console.log("  runner      =", record.runner);
console.log("  autoPort    =", record.autoPort);
console.log("  login       =", record.gate && record.gate.login);
console.log("  servicePort =", record.gate && record.gate.servicePort);
console.log("  injection   =", JSON.stringify(record.injection));
console.log("  jest        =", JSON.stringify(record.jest));
console.log("  duration    =", record.durationSeconds + "s");
console.log("");
console.log("junit.xml");
console.log("  testsuites @tests =", all("tests")[0], " @failures =", all("failures")[0], " @time =", all("time")[0]);
for (const m of xml.matchAll(/<testsuite name="([^"]+)"[^>]*tests="(\d+)"[^>]*failures="(\d+)"/g)) {
  console.log(`  suite ${m[1]}: tests=${m[2]} failures=${m[3]}`);
}
console.log("");
console.log("testcases");
for (const m of xml.matchAll(/<testcase classname="([^"]+)" name="([^"]+)" time="([^"]+)"/g)) {
  console.log(`  [ok] ${m[2]} (${m[1]}, ${m[3]}s)`);
}
