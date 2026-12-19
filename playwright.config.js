// @ts-check
const { defineConfig, devices } = require("@playwright/test");

/**
 * GitTune 是单文件 SPlayer-Next 插件，仓库内没有独立 Web 服务。
 * 测试通过 page.goto('about:blank') + 注入脚本的方式运行 GitTune.js，
 * 因此不配置 webServer；baseURL 仅作为占位保留。
 */
module.exports = defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["html", { open: "never" }], ["list"]],
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
