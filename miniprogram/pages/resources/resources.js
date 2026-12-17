const { demands } = require("../../mock/data.js");

Page({
  data: { demands, filter: "全部", filters: ["全部", "供应链", "市场", "服务", "其他"], empty: false },

  setFilter(e) {
    const filter = e.currentTarget.dataset.value;
    const list = filter === "全部" ? demands : demands.filter((d) => d.category === filter);
    this.setData({ filter, demands: list, empty: list.length === 0 });
  },
});
