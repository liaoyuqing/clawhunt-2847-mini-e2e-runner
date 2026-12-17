// 环境注入：构建期由 scripts/inject-env.mjs 生成 config/env.js；
// 未注入时回退到 config/env.fallback.js，保证源码在本地也能直接编译。
let env;
try {
  env = require("./config/env.js");
} catch (err) {
  env = require("./config/env.fallback.js");
}

App({
  globalData: {
    env,
    // 会员空间平台（虚构演示数据，不含任何真实企业或个人）
    org: { id: "org-demo-001", name: "会员空间平台" },
  },
});
