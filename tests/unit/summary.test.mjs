// 汇总判定：通过 / 失败 / 离线（未执行）/ 结果过期，必须区分清楚。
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

test("产物完整且全部通过 → 通过，退出码 0", () => {
  const r = run("tests/fixtures/summary/passed");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /\*\*通过\*\*/);
  assert.equal(r.stdout.includes("未执行"), false);
});

test("有用例失败 → 失败，退出码 1", () => {
  const r = run("tests/fixtures/summary/failed");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\*\*失败\*\*/);
});

test("没有任何产物（执行机离线）→ 未执行，退出码 2，且不出现「通过」", () => {
  const r = run("tests/fixtures/summary/offline-empty");
  assert.equal(r.status, 2);
  assert.match(r.stdout, /\*\*未执行\*\*/);
  assert.equal(r.stdout.includes("**通过**"), false);
});

test("运行记录超过 26 小时 → 未执行", () => {
  const r = run("tests/fixtures/summary/stale");
  assert.equal(r.status, 2);
  assert.match(r.stdout, /\*\*未执行\*\*/);
  assert.match(r.stdout, /过期/);
});

test("门禁失败（登录态）→ 失败而不是未执行，并带出原因", () => {
  const r = run("tests/fixtures/summary/blocked");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\*\*失败\*\*/);
  assert.match(r.stdout, /登录态/);
});
