const { member } = require("../../mock/data.js");

Page({
  data: { member, renewed: false },

  renew() {
    // 演示用：本地置位，不发起任何网络请求
    this.setData({ renewed: true });
  },
});
