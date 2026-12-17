// 离线（stub 驱动）专用：唯一差别是把 miniprogram-automator 换成受控替身，用例、超时、报告格式不变。
const base = require("./jest.config.cjs");

module.exports = {
  ...base,
  moduleNameMapper: {
    "^miniprogram-automator$": "<rootDir>/tests/fixtures/mock-automator/index.js",
  },
  reporters: [
    "default",
    [
      "jest-junit",
      {
        outputDirectory: "<rootDir>/artifacts/offline",
        outputName: "junit.xml",
        suiteName: "mini-e2e-stub",
        classNameTemplate: "{filepath}",
        titleTemplate: "{title}",
        addFileAttribute: true,
      },
    ],
  ],
};