const { openPage, step } = require("../helpers/session");

describe("会员卡", () => {
  let page;

  beforeAll(async () => {
    page = await openPage("/pages/member/member");
  });

  test("会员卡号、姓名与等级正确展示", async () => {
    await step("member-render", async () => {
      expect(await (await page.$("#card-no")).text()).toBe("M-000123");
      expect(await (await page.$("#member-name")).text()).toBe("李·示例");
      expect(await (await page.$("#member-level")).text()).toBe("金卡会员");
    });
  });

  test("三项会员权益全部渲染", async () => {
    await step("member-benefits", async () => {
      const items = await page.$$(".benefit");
      expect(items.length).toBe(3);
    });
  });

  test("点击续期后出现提交提示", async () => {
    await step("member-renew", async () => {
      expect(await page.$("#renewed-tip")).toBeNull();
      await (await page.$("#btn-renew")).tap();
      await page.waitFor(500);
      expect(await (await page.$("#renewed-tip")).text()).toBe("已提交续期申请（演示）");
    });
  });
});
