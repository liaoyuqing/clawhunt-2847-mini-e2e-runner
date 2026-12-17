// 构建期注入脚本（scripts/inject-env.mjs）会生成同目录的 env.js。
// env.js 缺失时由 app.js 回退到本文件，保证源码在未注入的情况下也能编译。
module.exports = { envName: "local", apiBase: "", runTag: "unset" };
