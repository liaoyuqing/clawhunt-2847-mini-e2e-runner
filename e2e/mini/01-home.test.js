const { connect, openPage, step } = require("../helpers/session");

describe("首页 · 会员空间概览", () => {
  let page;

  beforeAll(async () => {
    page = await openPage("/pages/index/index");
  });

  test("首页渲染标题与两处空间", async () => {
    await step("home-render", async () => {
      const title = await page.$(".h1");
      expect(await title.text()).toBe("会员空间平台");
      const spaces = await page.$$(".space-item");
      expect(spaces.length).toBe(2);
    });
  });

  test("构建注入的测试环境地址显示在页面上", async () => {
    await step("home-injection", async () => {
      const envName = await (await page.$("#env-name")).text();
      const apiBase = await (await page.$("#api-base")).text();
      expect(envName).toBe(process.env.MINI_EXPECT_ENV_NAME);
      expect(apiBase).toBe(process.env.MINI_EXPECT_API_BASE);
    });
  });

  test("点击「查看会员卡」跳转到会员卡页", async () => {
    await step("home-navigate", async () => {
      const btn = await page.$("#btn-member");
      await btn.tap();
      await page.waitFor(800);
      const mini = await connect();
      const current = await mini.currentPage();
      expect(current.path).toBe("pages/member/member");
    });
  });
});
