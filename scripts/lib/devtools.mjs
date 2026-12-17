// 微信开发者工具定位、端口探测、CLI 调用的公共实现（Windows / macOS）。
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const IS_WIN = process.platform === "win32";

export const DEFAULT_AUTO_PORT = 9420;

// CLI 位置：环境变量优先，其次按平台常见安装路径探测。
export function resolveCli(override) {
  if (override) return fs.existsSync(override) ? override : null;
  if (process.env.WX_DEVTOOLS_CLI) {
    return fs.existsSync(process.env.WX_DEVTOOLS_CLI) ? process.env.WX_DEVTOOLS_CLI : null;
  }
  const candidates = [];
  if (IS_WIN) {
    for (const base of [
      process.env["ProgramFiles(x86)"],
      process.env.ProgramFiles,
      process.env.LOCALAPPDATA,
    ]) {
      if (!base) continue;
      candidates.push(path.join(base, "Tencent", "微信web开发者工具", "cli.bat"));
    }
    // 自定义安装目录（本机常见做法），可用 WX_DEVTOOLS_HOME 覆盖；
    // 标准环境变量 WX_DEVTOOLS_CLI 仍是最优先入口。
    const home = process.env.WX_DEVTOOLS_HOME;
    if (home) candidates.push(path.join(home, "cli.bat"));
  } else {
    candidates.push("/Applications/wechatwebdevtools.app/Contents/MacOS/cli");
  }
  return candidates.find((p) => fs.existsSync(p)) || null;
}

// 开发者工具的 HTTP 服务端口记录在 User Data/<profile>/Default/.ide 里。
export function readServicePort() {
  if (process.env.WX_SERVICE_PORT) return Number(process.env.WX_SERVICE_PORT);
  const roots = IS_WIN
    ? [path.join(os.homedir(), "AppData", "Local", "微信开发者工具", "User Data")]
    : [path.join(os.homedir(), "Library", "Application Support", "微信开发者工具", "User Data")];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const files = [];
    for (const dir of fs.readdirSync(root)) {
      if (dir.startsWith(".") || dir.includes(".bak-")) continue;
      const p = path.join(root, dir, "Default", ".ide");
      if (fs.existsSync(p)) files.push({ p, mtime: fs.statSync(p).mtimeMs });
    }
    files.sort((a, b) => b.mtime - a.mtime);
    if (files.length) {
      const txt = fs.readFileSync(files[0].p, "utf8").trim();
      const port = Number(txt.replace(/\D+/g, ""));
      if (Number.isInteger(port) && port > 0) return port;
    }
  }
  return null;
}

export function probePort(host, port, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.connect(port, host);
  });
}

const quote = (s) => (/[\s"]/.test(s) ? '"' + s.replace(/"/g, '\\"') + '"' : s);

// 调用 CLI：返回 { code, stdout, stderr, text, timedOut }
export function runCli(cli, args, timeoutMs = 120000) {
  return new Promise((resolve) => {
    const cmd = [quote(cli), ...args.map(quote)].join(" ");
    const child = spawn(cmd, { shell: true, windowsHide: true, env: { ...process.env } });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, text: stdout + "\n" + stderr, timedOut });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + "\n" + err.message, text: stdout + "\n" + stderr, timedOut });
    });
  });
}

export function parseLogin(text) {
  const m = /\{"login"\s*:\s*(true|false)\}/.exec(text);
  if (!m) return null;
  return m[1] === "true";
}

export function tail(text, lines = 6) {
  return text.split(/\r?\n/).filter(Boolean).slice(-lines).join(" | ");
}
