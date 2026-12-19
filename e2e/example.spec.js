const { test, expect } = require("./fixtures");

test.describe("GitTune 插件加载", () => {
  test("应向宿主注册播放事件与全部设置项", async ({ gittune: page }) => {
    const { registered, playerListeners, settingListeners } =
      await page.evaluate(() => ({
        registered: window.__gittune.registered,
        playerListeners: Object.keys(window.__gittune.playerListeners),
        settingListeners: Object.keys(window.__gittune.settingListeners),
      }));

    expect(registered.events).toEqual(["trackChange", "playStateChange"]);
    expect(registered.settings.map((setting) => setting.key)).toEqual([
      "enabled",
      "githubToken",
      "template",
      "statusEmoji",
      "duration",
      "showPaused",
    ]);
    expect(playerListeners).toEqual(
      expect.arrayContaining(["trackChange", "playStateChange"]),
    );
    expect(settingListeners).toEqual(
      expect.arrayContaining([
        "enabled",
        "githubToken",
        "template",
        "statusEmoji",
        "duration",
        "showPaused",
      ]),
    );
  });

  test("未配置 Token 时只记录一次警告，不发起网络请求", async ({
    gittune: page,
  }) => {
    await page.evaluate(() => {
      const state = window.__gittune;
      for (let i = 0; i < 3; i += 1) {
        state.playerListeners.playStateChange.forEach((callback) =>
          callback({ state: "playing" }),
        );
      }
    });

    // 三次播放状态事件都会各触发一次同步并读取配置，但警告只应记录一次。
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__gittune.settingReads.filter(
              (key) => key === "githubToken",
            ).length,
        ),
      )
      .toBe(3);

    const state = await page.evaluate(() => ({
      requests: window.__gittune.requests,
      warns: window.__gittune.logs.filter((entry) => entry.level === "warn"),
    }));
    expect(state.requests).toHaveLength(0);
    expect(state.warns).toHaveLength(1);
    expect(String(state.warns[0].args[0])).toContain("未配置 GitHub Token");
  });
});

test.describe("GitTune 状态同步", () => {
  test.use({
    pluginSettings: {
      enabled: true,
      githubToken: "ghp_test_token",
      template: "Listening {title} - {artist}",
      statusEmoji: "🎵",
      duration: 5,
      showPaused: false,
    },
  });

  test("播放时应先读取可见范围，再通过 GraphQL 写入自定义状态", async ({
    gittune: page,
  }) => {
    await page.evaluate(() => {
      const state = window.__gittune;
      state.playerListeners.trackChange.forEach((callback) =>
        callback({
          track: {
            title: "晴天",
            artists: [{ name: "周杰伦" }],
            album: { name: "叶惠美" },
          },
        }),
      );
      state.playerListeners.playStateChange.forEach((callback) =>
        callback({ state: "playing" }),
      );
    });

    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__gittune.requests.filter(
              (request) => request.kind === "mutation",
            ).length,
        ),
      )
      .toBe(1);

    const requests = await page.evaluate(() => window.__gittune.requests);
    expect(requests.map((request) => request.kind)).toEqual([
      "query",
      "mutation",
    ]);
    expect(requests[0].url).toBe("https://api.github.com/graphql");
    expect(requests[1].url).toBe("https://api.github.com/graphql");

    const mutation = requests[1].payload;
    expect(mutation.variables).toMatchObject({
      message: "Listening 晴天 - 周杰伦",
      emoji: "🎵",
      organizationId: null,
      limitedAvailability: false,
    });
    const expiresAt = Date.parse(mutation.variables.expiresAt);
    expect(Number.isFinite(expiresAt)).toBe(true);
    expect(expiresAt).toBeGreaterThan(Date.now());
  });
});
