// 与开发者工具自动化会话的共享句柄：连接、打开页面、失败截图。
const fs = require("node:fs");
const path = require("node:path");
const automator = require("miniprogram-automator");

const AUTO_PORT = Number(process.env.WX_AUTO_PORT || 9420);
const SHOT_DIR = path.resolve(process.env.MINI_SHOT_DIR || "artifacts/screenshots");

let mp = null;

async function connect() {
  if (mp) return mp;
  mp = await automator.connect({ wsEndpoint: "ws://127.0.0.1:" + AUTO_PORT });
  return mp;
}

// 打开页面：开发者工具刚进入自动化模式时页面尚未注册，这里做有限重试，
// 不把「还没编译完」误判成用例失败。
async function openPage(route, tries = 12) {
  const mini = await connect();
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    try {
      const page = await mini.reLaunch(route);
      await page.waitFor(400);
      if (await page.$("view")) return page;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("页面 " + route + " 在 " + tries + " 次重试后仍未渲染：" + (lastErr ? lastErr.message : "空页面"));
}

async function screenshotOnFailure(name) {
  try {
    const mini = await connect();
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    const file = path.join(SHOT_DIR, name.replace(/[^\w.-]+/g, "_") + "-" + Date.now() + ".png");
    await mini.screenshot({ path: file });
    if (!fs.existsSync(file)) return null;
    console.log("[evidence] 失败截图已保存：" + path.relative(process.cwd(), file));
    return file;
  } catch (err) {
    console.log("[evidence] 失败截图未能生成：" + err.message);
    return null;
  }
}

// 断言块包一层：任何断言失败都先留截图，再把原错误抛回给 Jest。
async function step(name, fn) {
  try {
    return await fn();
  } catch (err) {
    await screenshotOnFailure(name);
    throw err;
  }
}

async function disconnect() {
  if (!mp) return;
  try {
    await mp.disconnect();
  } finally {
    mp = null;
  }
}

module.exports = { connect, openPage, step, screenshotOnFailure, disconnect, AUTO_PORT };
