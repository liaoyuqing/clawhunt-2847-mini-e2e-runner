#!/usr/bin/env node
// 构建期注入：把测试环境接口地址写进小程序生成的 config/env.js。
// 业务源码不改，只读环境变量；输出文件不入库（.gitignore）。
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};

const out = path.resolve(opt("--out", "miniprogram/config/env.js"));
const envName = opt("--env-name", process.env.MINI_ENV_NAME || "test");
const apiBase = opt("--api-base", process.env.MINI_API_BASE || "");
const runTag = opt("--run-tag", process.env.MINI_RUN_TAG || new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14));

if (!apiBase) {
  console.error("[inject] 失败：未提供测试环境接口地址（环境变量 MINI_API_BASE 为空）");
  process.exit(2);
}
if (!/^https?:\/\/[^\s'"`]+$/.test(apiBase)) {
  console.error(`[inject] 失败：接口地址不是合法的 http(s) URL：${apiBase}`);
  process.exit(2);
}

const body = `// 由 scripts/inject-env.mjs 生成，请勿手改（构建产物，不入库）
module.exports = {
  envName: "${envName}",
  apiBase: "${apiBase}",
  runTag: "${runTag}",
};
`;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, body, "utf8");
const sha = createHash("sha256").update(body).digest("hex").slice(0, 16);
console.log(`[inject] 写入 ${path.relative(process.cwd(), out)}（${Buffer.byteLength(body)} 字节，sha256:${sha}）`);
console.log(`[inject] envName=${envName} apiBase=${apiBase} runTag=${runTag}`);
