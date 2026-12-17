// 反向对照专用：只跑故意失败的用例，验证失败截图与 JUnit 失败记录。
const base = require("./jest.config.cjs");

module.exports = {
  ...base,
  testMatch: ["<rootDir>/e2e/negative/**/*.test.js"],
  reporters: [
    "default",
    [
      "jest-junit",
      {
        outputDirectory: "<rootDir>/artifacts/negative",
        outputName: "junit.xml",
        suiteName: "mini-e2e-negative",
        classNameTemplate: "{filepath}",
        titleTemplate: "{title}",
        addFileAttribute: true,
      },
    ],
  ],
};
