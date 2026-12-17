// 反向对照：故意失败，验证失败截图与 JUnit 记失败确实会发生。
// 不进默认 testMatch，只在 `npm run e2e:negative` 时单独执行。
const { openPage, step } = require("../helpers/session");

describe("反向对照 · 失败取证", () => {
  test("故意与页面文本不符，应产生失败截图", async () => {
    const page = await openPage("/pages/index/index");
    await step("negative-mismatch", async () => {
      const title = await (await page.$(".h1")).text();
      expect(title).toBe("这个标题不存在");
    });
  });
});
