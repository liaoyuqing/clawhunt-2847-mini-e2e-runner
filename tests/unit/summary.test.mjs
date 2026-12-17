// 汇总判定：通过 / 失败 / 需重跑 / 未执行，必须区分清楚。
// 重点保证：过期不冒充通过；失败记录再旧也是失败；没有产物才是未执行。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const run = (input) =>
  spawnSync(process.execPath, [path.join(ROOT, "scripts", "summary.mjs"), "--input", input, "--max-age-hours", "26"], {
    cwd: ROOT,
    encoding: "utf8",
  });

const row = (stdout) => stdout.split("\n").find((l) => l.startsWith("| 小程序") ) || "";

test("26 小时内全部通过 → 通过，退出码 0", () => {
  const r = run("tests/fixtures/summary/passed");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /\*\*通过\*\*/);
  assert.equal(r.stdout.includes("未执行"), false);
  assert.equal(r.stdout.includes("需重跑"), false);
});

test("26 小时内有用例失败 → 失败，退出码 1", () => {
  const r = run("tests/fixtures/summary/failed");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\*\*失败\*\*/);
  assert.match(r.stdout, /2 条用例失败/);
});

test("没有任何产物（执行机离线）→ 未执行，退出码 2，且不出现「通过」", () => {
  const r = run("tests/fixtures/summary/offline-empty");
  assert.equal(r.status, 2);
  assert.match(r.stdout, /\*\*未执行\*\*/);
  assert.equal(r.stdout.includes("**通过**"), false);
});

test("通过的记录超过 26 小时 → 需重跑（退出码 1，不得写成通过）", () => {
  const r = run("tests/fixtures/summary/stale");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\*\*需重跑\*\*/);
  assert.equal(r.stdout.includes("**通过**"), false);
  assert.match(r.stdout, /过期/);
});

test("失败的记录超过 26 小时 → 仍是失败，不能因过期变成未执行或通过", () => {
  const r = run("tests/fixtures/summary/stale-failed");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\*\*失败\*\*/);
  assert.match(r.stdout, /43\.0 小时前|小时前/);
  assert.equal(r.stdout.includes("**未执行**"), false);
  assert.equal(r.stdout.includes("**通过**"), false);
});

test("门禁失败（登录态）→ 失败而不是未执行，并带出原因", () => {
  const r = run("tests/fixtures/summary/blocked");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\*\*失败\*\*/);
  assert.match(r.stdout, /登录态/);
});

test("输出行只给一种状态标签，避免读者误读", () => {
  const r = run("tests/fixtures/summary/stale");
  const labels = ["**通过**", "**失败**", "**需重跑**", "**未执行**"].filter((l) => row(r.stdout).includes(l));
  assert.deepEqual(labels, ["**需重跑**"]);
});
