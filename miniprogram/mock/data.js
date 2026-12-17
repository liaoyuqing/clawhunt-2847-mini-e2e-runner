// 全部为虚构演示数据
const member = {
  name: "李·示例",
  cardNo: "M-000123",
  level: "金卡会员",
  levelKey: "gold",
  points: 1280,
  benefits: ["每周 2 次共享会议室", "活动优先报名", "资源对接直通"],
};

const spaces = [
  { id: "sp-01", name: "三号共享路演厅", seats: 80, status: "空闲" },
  { id: "sp-02", name: "五层洽谈区", seats: 12, status: "使用中" },
];

const demands = [
  { id: "dm-01", title: "寻找华东区仓储合作", category: "供应链", owner: "会员企业 A", budget: 120000, unit: "CNY" },
  { id: "dm-02", title: "对接品牌联名活动资源", category: "市场", owner: "会员企业 B", budget: 45000, unit: "CNY" },
  { id: "dm-03", title: "征集企业数字化培训讲师", category: "服务", owner: "会员企业 C", budget: 8000, unit: "CNY" },
];

module.exports = { member, spaces, demands };
