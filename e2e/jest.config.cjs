// 小程序 e2e：单 worker 顺序执行，共用同一个开发者工具自动化会话。
module.exports = {
  rootDir: "..",
  testEnvironment: "node",
  testMatch: ["<rootDir>/e2e/mini/**/*.test.js"],
  testTimeout: 60000,
  maxWorkers: 1,
  setupFilesAfterEnv: ["<rootDir>/e2e/helpers/teardown.js"],
  bail: false,
  reporters: [
    "default",
    [
      "jest-junit",
      {
        outputDirectory: "<rootDir>/artifacts",
        outputName: "junit.xml",
        suiteName: "mini-e2e",
        classNameTemplate: "{filepath}",
        titleTemplate: "{title}",
        addFileAttribute: true,
      },
    ],
  ],
};
