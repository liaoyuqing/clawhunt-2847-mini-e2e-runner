const { member, spaces, demands } = require("../../mock/data.js");

Page({
  data: {
    member,
    spaces,
    demands: demands.slice(0, 2),
    envName: "",
    apiBase: "",
    runTag: "",
  },

  onLoad() {
    const env = getApp().globalData.env || {};
    this.setData({
      envName: env.envName || "local",
      apiBase: env.apiBase || "(未注入)",
      runTag: env.runTag || "unset",
    });
  },

  goMember() {
    wx.navigateTo({ url: "/pages/member/member" });
  },

  goResources() {
    wx.navigateTo({ url: "/pages/resources/resources" });
  },
});
