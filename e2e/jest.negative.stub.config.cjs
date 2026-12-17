// 离线（stub 驱动）反向对照：故意失败的用例 + automator 替身，验证失败截图与 JUnit failure 在离线也产出。
const base = require("./jest.config.cjs");

module.exports = {
  ...base,
  testMatch: ["<rootDir>/e2e/negative/**/*.test.js"],
  moduleNameMapper: {
    "^miniprogram-automator$": "<rootDir>/tests/fixtures/mock-automator/index.js",
  },
  reporters: [
    "default",
    [
      "jest-junit",
      {
        outputDirectory: "<rootDir>/artifacts/negative-stub",
        outputName: "junit.xml",
        suiteName: "mini-e2e-negative-stub",
        classNameTemplate: "{filepath}",
        titleTemplate: "{title}",
        addFileAttribute: true,
      },
    ],
  ],
};