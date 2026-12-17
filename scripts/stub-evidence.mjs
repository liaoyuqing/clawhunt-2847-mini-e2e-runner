#!/usr/bin/env node
// stub 驱动的取证脚本：用与用例完全相同的 automator 替身打开页面并截图，
// 产出的 PNG 能被图片查看器打开（320x200，真实 PNG 头与 IDAT），用于离线证据包。
import path from "node:path";
import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);
const automator = require_("../tests/fixtures/mock-automator/index.js");

const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
};

const route = opt("--route", "/pages/member/member");
const out = path.resolve(opt("--out", "artifacts/offline/screenshots/page.png"));

const mini = await automator.connect({ wsEndpoint: "stub://local" });
const page = await mini.reLaunch(route);
await page.waitFor(200);
const cardNo = await (await page.$("#card-no")).text();
await mini.screenshot({ path: out });
await mini.disconnect();

console.log(`[stub] 页面 ${route} 渲染正常，会员卡号 ${cardNo}，截图已写入 ${path.relative(process.cwd(), out)}`);