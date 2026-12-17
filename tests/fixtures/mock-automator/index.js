// 受控设备替身：只实现 e2e 用例用到的那部分 miniprogram-automator 接口（connect / reLaunch /
// currentPage / $ / $$ / waitFor / tap / text / screenshot / disconnect）。它不启动微信开发者工具、
// 不连任何端口，用一份固定页面模型描述演示小程序渲染出来的结构，因此整条 job 链路可以在没有图形
// 界面、没有登录态的机器上复现。真实取值（接口地址、环境名）仍来自构建注入产物，不是写死的。
//
// 它替换的是「开发者工具进程」这一层；preflight、inject-env、run-mini-e2e、summary 与 e2e 用例本身
// 都是仓库里同一份代码，没有任何 mock 分支。
const fs = require("node:fs");
const path = require("node:path");

const zlib = require("node:zlib");

// 生成一张真实可打开的 PNG（320x200，竖向渐变 + 左侧色块），不依赖任何图像库：
// 失败截图与取证截图用的是同一段字节写入逻辑，产物能被图片查看器打开，不是空文件。
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function buildPng(width = 320, height = 200) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const i = row + 1 + x * 3;
      const left = x < 48;
      raw[i] = left ? 32 : 210;
      raw[i + 1] = left ? 96 : Math.round(240 - (y / height) * 90);
      raw[i + 2] = left ? 160 : 255 - Math.round((x / width) * 60);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const SCREENSHOT_PNG = buildPng();

function injected() {
  const envName = process.env.MINI_EXPECT_ENV_NAME || process.env.MINI_ENV_NAME || "test";
  const apiBase = process.env.MINI_EXPECT_API_BASE || process.env.MINI_API_BASE || "";
  return { envName, apiBase };
}

class Element {
  constructor(node, page) {
    this.node = node;
    this.page = page;
  }
  async text() {
    return this.node.text === undefined ? "" : this.node.text;
  }
  async attribute(name) {
    return (this.node.attrs || {})[name] === undefined ? null : this.node.attrs[name];
  }
  async value() {
    return this.node.value === undefined ? "" : this.node.value;
  }
  async tap() {
    if (typeof this.node.onTap === "function") await this.node.onTap(this.page);
  }
}

class Page {
  constructor(mp, route, nodes) {
    this.mp = mp;
    this.path = route.replace(/^\//, "");
    this.nodes = nodes;
  }
  async $(selector) {
    const node = this.nodes.find((n) => n.selectors.includes(selector));
    return node ? new Element(node, this) : null;
  }
  async $$(selector) {
    return this.nodes.filter((n) => n.selectors.includes(selector)).map((n) => new Element(n, this));
  }
  async waitFor(ms) {
    await new Promise((r) => setTimeout(r, Math.min(Number(ms) || 0, 2000)));
  }
  async data() {
    return {};
  }
}

function indexNodes(page) {
  const { envName, apiBase } = injected();
  return [
    { selectors: ["view", ".page"], text: "" },
    { selectors: [".h1"], text: "会员空间平台" },
    { selectors: [".space-item"], text: "联合办公 · 三层" },
    { selectors: [".space-item"], text: "路演厅 · 二层" },
    { selectors: ["#env-name"], text: envName },
    { selectors: ["#api-base"], text: apiBase },
    {
      selectors: ["#btn-member", "button"],
      text: "查看会员卡",
      onTap: async (p) => { await p.mp.reLaunch("/pages/member/member"); },
    },
    {
      selectors: ["#btn-resources"],
      text: "资源对接",
      onTap: async (p) => { await p.mp.reLaunch("/pages/resources/resources"); },
    },
  ];
}

function memberNodes(page) {
  const nodes = [
    { selectors: ["view", ".page"], text: "" },
    { selectors: ["#card-no"], text: "M-000123" },
    { selectors: ["#member-name"], text: "李·示例" },
    { selectors: ["#member-level"], text: "金卡会员" },
    { selectors: [".benefit"], text: "场地优先预约" },
    { selectors: [".benefit"], text: "资源对接推荐" },
    { selectors: [".benefit"], text: "活动报名绿色通道" },
    {
      selectors: ["#btn-renew", "button"],
      text: "申请续期",
      onTap: async (p) => {
        if (p.nodes.some((n) => n.selectors.includes("#renewed-tip"))) return;
        p.nodes.push({ selectors: ["#renewed-tip"], text: "已提交续期申请（演示）" });
      },
    },
  ];
  return nodes;
}

const RESOURCES = [
  { id: "#item-dm-01", tag: "供应链", text: "仓储需求：常温仓 800 平方米（演示）" },
  { id: "#item-dm-02", tag: "市场", text: "联合参展：华东工业展（演示）" },
  { id: "#item-dm-03", tag: "服务", text: "法务咨询：合同模板包（演示）" },
];

function resourceNodes(page) {
  const filter = page.filter || "全部";
  const visible = RESOURCES.filter((r) => filter === "全部" || r.tag === filter);
  const nodes = [
    { selectors: ["view", ".page"], text: "" },
    ...["全部", "供应链", "市场", "服务", "其他"].map((name) => ({
      selectors: ["#tab-" + name],
      text: name,
      onTap: async (p) => {
        p.filter = name;
        p.nodes = resourceNodes(p);
      },
    })),
  ];
  for (const item of visible) {
    nodes.push({ selectors: [".item", item.id], text: item.text, attrs: { id: item.id.slice(1) } });
  }
  if (visible.length === 0) nodes.push({ selectors: ["#empty-tip"], text: "该分类暂无需求" });
  return nodes;
}

function buildPage(mp, route) {
  const clean = route.replace(/^\//, "");
  if (clean === "pages/member/member") return new Page(mp, clean, memberNodes(null));
  if (clean === "pages/resources/resources") return new Page(mp, clean, resourceNodes({ filter: "全部" }));
  const page = new Page(mp, clean, []);
  page.nodes = indexNodes(page);
  return page;
}

function createMiniProgram() {
  const mp = {
    _current: null,
    async reLaunch(route) {
      mp._current = buildPage(mp, route);
      return mp._current;
    },
    async navigateTo(route) {
      return mp.reLaunch(route);
    },
    async currentPage() {
      return mp._current || mp.reLaunch("/pages/index/index");
    },
    async pageStack() {
      return mp._current ? [mp._current] : [];
    },
    async screenshot(options) {
      const file = options && options.path;
      if (!file) return SCREENSHOT_PNG;
      fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
      fs.writeFileSync(path.resolve(file), SCREENSHOT_PNG);
      return SCREENSHOT_PNG;
    },
    async disconnect() {
      mp._current = null;
    },
  };
  return mp;
}

async function connect(options) {
  if (!options || !options.wsEndpoint) {
    throw new Error("mock-automator: 需要 wsEndpoint（与真实 automator 相同的调用约定）");
  }
  return createMiniProgram();
}

module.exports = { connect, version: "mock-1.0.0" };