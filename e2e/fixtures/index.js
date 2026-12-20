const path = require("node:path");
const { test: base, expect } = require("@playwright/test");

const PLUGIN_PATH = path.resolve(__dirname, "..", "..", "GitTune.js");

const DEFAULT_SETTINGS = {
  enabled: true,
  githubToken: "",
  template: "Listening {title} - {artist}",
  statusEmoji: "",
  duration: 5,
  showPaused: false,
};

/**
 * 在页面任何脚本执行前注入一个最小的 SPlayer-Next 宿主模拟。
 * 模拟的 splayer.request 会根据 GraphQL payload 自动返回可见性查询或
 * changeUserStatus 写入的响应，并把解析后的 payload 记录到 window.__gittune。
 */
async function installMockHost(page, settings) {
  await page.addInitScript((mergedSettings) => {
    const state = {
      registered: null,
      settings: mergedSettings,
      playerListeners: {},
      settingListeners: {},
      requests: [],
      logs: [],
      settingReads: [],
      // 远端当前状态（模拟用户在 GitHub 上的自定义状态）：
      // 查询请求返回它，写入/清除 mutation 成功后同步更新它。
      remoteStatus: null,
      // 显式控制等待阶段，避免用真实时间窗口造成测试抖动：
      // holdQueries 时查询响应挂起，直到测试释放 heldQueries。
      holdQueries: false,
      heldQueries: [],
      // holdRetries 时拦截插件 1–1.25 秒的写入重试等待，直到测试释放 heldRetries。
      holdRetries: false,
      heldRetries: [],
      // 让下一次写入 mutation 返回 500（可重试失败），且不更新 remoteStatus。
      failNextMutation: false,
    };
    window.__gittune = state;

    // 只拦截重试等待区间内的定时器（RETRY_BASE_MS 起、按 2 的幂增长，首次
    // 约 1–1.25 秒）；不改变其他定时器与 Date，其他测试仍使用真实时间。
    const nativeSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
      const ms = Number(delay);
      if (state.holdRetries && ms >= 900 && ms <= 2000) {
        state.heldRetries.push(() => callback(...args));
        return -1;
      }
      return nativeSetTimeout(callback, delay, ...args);
    };

    function respond(url, options) {
      const payload = JSON.parse(options.body);
      const query = String(payload.query || "");
      const headers = options.headers ? { ...options.headers } : {};
      if (query.includes("changeUserStatus")) {
        state.requests.push({ kind: "mutation", url, payload, headers });
        if (state.failNextMutation) {
          state.failNextMutation = false;
          return {
            status: 500,
            headers: {},
            body: { errors: [{ message: "mock mutation failure" }] },
          };
        }
        const vars = payload.variables || {};
        const cleared = vars.message === null || vars.message === undefined;
        state.remoteStatus = cleared
          ? null
          : {
              message: vars.message,
              emoji: vars.emoji ?? null,
              expiresAt: vars.expiresAt ?? null,
              organization: vars.organizationId
                ? { id: vars.organizationId }
                : null,
              indicatesLimitedAvailability: vars.limitedAvailability === true,
            };
        return {
          status: 200,
          headers: {},
          body: {
            data: {
              changeUserStatus: {
                status: state.remoteStatus,
              },
            },
          },
        };
      }
      state.requests.push({ kind: "query", url, payload, headers });
      return {
        status: 200,
        headers: {},
        body: { data: { viewer: { status: state.remoteStatus } } },
      };
    }

    window.splayer = {
      register(config) {
        state.registered = config;
      },
      getSetting(key) {
        state.settingReads.push(key);
        return state.settings[key];
      },
      request(url, options) {
        try {
          const isQuery = !String(
            JSON.parse(options.body).query || "",
          ).includes("changeUserStatus");
          const response = respond(url, options);
          if (state.holdQueries && isQuery) {
            // 响应由测试显式释放；请求已记录，测试可确认当前正处于查询等待阶段。
            return new Promise((resolve) => {
              state.heldQueries.push(() => resolve(response));
            });
          }
          return Promise.resolve(response);
        } catch (err) {
          return Promise.reject(err);
        }
      },
      player: {
        on(event, callback) {
          (state.playerListeners[event] ||= []).push(callback);
        },
      },
      onSettingChange(key, callback) {
        (state.settingListeners[key] ||= []).push(callback);
      },
      log: {
        info: (...args) => state.logs.push({ level: "info", args }),
        debug: (...args) => state.logs.push({ level: "debug", args }),
        warn: (...args) => state.logs.push({ level: "warn", args }),
        error: (...args) => state.logs.push({ level: "error", args }),
      },
    };
  }, settings);
}

const test = base.extend({
  pluginSettings: [{ ...DEFAULT_SETTINGS }, { option: true }],

  /** 已加载 GitTune.js 并注入宿主模拟的页面。 */
  gittune: async ({ page, pluginSettings }, use) => {
    await installMockHost(page, pluginSettings);
    await page.goto("about:blank");
    await page.addScriptTag({ path: PLUGIN_PATH });
    await page.waitForFunction(() =>
      window.__gittune.logs.some(
        (entry) => entry.level === "info" && String(entry.args[0]).includes("GitTune 已加载"),
      ),
    );
    await use(page);
  },
});

module.exports = { test, expect, PLUGIN_PATH, DEFAULT_SETTINGS };
