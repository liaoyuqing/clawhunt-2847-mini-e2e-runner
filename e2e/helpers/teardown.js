// 每个测试文件结束后关闭自动化会话，避免 Jest 因 websocket 常驻不退出。
const { disconnect } = require("./session");

afterAll(async () => {
  await disconnect();
});
