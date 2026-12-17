const { openPage, step } = require("../helpers/session");

describe("资源对接", () => {
  let page;

  beforeAll(async () => {
    page = await openPage("/pages/resources/resources");
  });

  test("默认展示三条资源需求", async () => {
    await step("resources-list", async () => {
      const items = await page.$$(".item");
      expect(items.length).toBe(3);
    });
  });

  test("按「供应链」筛选后只剩一条", async () => {
    await step("resources-filter", async () => {
      await (await page.$("#tab-供应链")).tap();
      await page.waitFor(400);
      const items = await page.$$(".item");
      expect(items.length).toBe(1);
      expect(await (await page.$("#item-dm-01")).text()).toContain("仓储");
    });
  });

  test("筛选无数据的分类时展示空态", async () => {
    await step("resources-empty", async () => {
      await (await page.$("#tab-其他")).tap();
      await page.waitFor(400);
      expect(await (await page.$("#empty-tip")).text()).toBe("该分类暂无需求");
      expect((await page.$$(".item")).length).toBe(0);
    });
  });
});
