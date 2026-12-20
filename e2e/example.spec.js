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

test.describe("GitTune 清除状态的条件", () => {
  test.describe("首次配置 Token", () => {
    test.use({
      pluginSettings: {
        enabled: true,
        githubToken: "",
        template: "Listening {title} - {artist}",
        statusEmoji: "",
        duration: 5,
        showPaused: false,
      },
    });

    test("已有手工状态时首次配置 Token 且播放器暂停，不应清除也不应发请求", async ({
      gittune: page,
    }) => {
      const result = await page.evaluate(async () => {
        const state = window.__gittune;
        const manualStatus = {
          message: "用户手动设置的状态",
          emoji: null,
          expiresAt: null,
          organization: null,
          indicatesLimitedAvailability: false,
        };
        state.remoteStatus = manualStatus;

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
          callback({ state: "paused" }),
        );
        await new Promise((resolve) => setTimeout(resolve, 30));

        const tokenReadsBefore = state.settingReads.filter(
          (key) => key === "githubToken",
        ).length;
        state.settings.githubToken = "ghp_first_token";
        state.settingListeners.githubToken.forEach((callback) => callback());
        await new Promise((resolve) => setTimeout(resolve, 60));

        return {
          tokenReadsBefore,
          tokenReadsAfter: state.settingReads.filter(
            (key) => key === "githubToken",
          ).length,
          requests: state.requests,
          mutations: state.requests.filter(
            (request) => request.kind === "mutation",
          ),
          remoteStatus: state.remoteStatus,
        };
      });

      // 确认 Token 变化监听确实执行了 push（重新读取了配置），而非回调没跑。
      expect(result.tokenReadsAfter).toBeGreaterThan(result.tokenReadsBefore);
      expect(result.mutations).toHaveLength(0);
      expect(result.requests).toHaveLength(0);
      expect(result.remoteStatus).toEqual({
        message: "用户手动设置的状态",
        emoji: null,
        expiresAt: null,
        organization: null,
        indicatesLimitedAvailability: false,
      });
    });
  });

  test.describe("停用后修改设置", () => {
    test.use({
      pluginSettings: {
        enabled: true,
        githubToken: "ghp_test_token",
        template: "Listening {title} - {artist}",
        statusEmoji: "",
        duration: 5,
        showPaused: false,
      },
    });

    test("关闭同步清除一次后切换暂停保持状态，不应再次发送清除请求", async ({
      gittune: page,
    }) => {
      const countMutations = () =>
        page.evaluate(
          () =>
            window.__gittune.requests.filter(
              (request) => request.kind === "mutation",
            ).length,
        );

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
      await expect.poll(countMutations).toBe(1);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              window.__gittune.remoteStatus &&
              window.__gittune.remoteStatus.message,
          ),
        )
        .toBe("Listening 晴天 - 周杰伦");
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 20)));

      // 关闭同步：插件应清除本插件写入的状态且只发送一次清除。
      await page.evaluate(() => {
        const state = window.__gittune;
        state.settings.enabled = false;
        state.settingListeners.enabled.forEach((callback) => callback());
      });
      await expect.poll(countMutations).toBe(2);
      await expect
        .poll(() => page.evaluate(() => window.__gittune.remoteStatus))
        .toBeNull();
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 30)));

      const settled = await page.evaluate(() => ({
        requests: window.__gittune.requests,
        remoteStatus: window.__gittune.remoteStatus,
      }));
      expect(settled.requests.length).toBe(4);
      expect(settled.requests[2].kind).toBe("query");
      expect(settled.requests[3].kind).toBe("mutation");
      expect(settled.requests[3].payload.variables.message).toBeNull();
      expect(settled.remoteStatus).toBeNull();

      // 停用后再进入暂停、反复切换「暂停时保持状态」：不得再发任何请求。
      await page.evaluate(async () => {
        const state = window.__gittune;
        state.playerListeners.playStateChange.forEach((callback) =>
          callback({ state: "paused" }),
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        for (const value of [true, false, true]) {
          state.settings.showPaused = value;
          state.settingListeners.showPaused.forEach((callback) => callback());
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
      });

      const afterToggle = await page.evaluate(() => ({
        requests: window.__gittune.requests,
        mutations: window.__gittune.requests.filter(
          (request) => request.kind === "mutation",
        ),
        remoteStatus: window.__gittune.remoteStatus,
      }));
      expect(afterToggle.requests).toHaveLength(settled.requests.length);
      expect(afterToggle.mutations).toHaveLength(2);
      expect(afterToggle.remoteStatus).toBeNull();
    });
  });
});

test.describe("GitTune 写入期间的隐私保护", () => {
  test.use({
    pluginSettings: {
      enabled: true,
      githubToken: "ghp_account_a",
      template: "Listening {title} - {artist}",
      statusEmoji: "",
      duration: 5,
      showPaused: false,
    },
  });

  test("可见范围查询返回前关闭同步，不应再用旧 Token 发送歌名", async ({
    gittune: page,
  }) => {
    await page.evaluate(() => {
      const state = window.__gittune;
      state.holdQueries = true;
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

    // 明确等到「可见范围查询已发出且响应被扣住」的阶段，而不是依赖时间窗口。
    await expect
      .poll(() => page.evaluate(() => window.__gittune.heldQueries.length))
      .toBe(1);

    await page.evaluate(() => {
      const state = window.__gittune;
      state.settings.enabled = false;
      state.settingListeners.enabled.forEach((callback) => callback());
    });
    // 停用后释放查询响应：插件必须在 mutation 发出前取消这次写入。
    await page.evaluate(() => {
      const state = window.__gittune;
      state.holdQueries = false;
      state.heldQueries.splice(0).forEach((release) => release());
    });

    await expect
      .poll(() =>
        page.evaluate(() =>
          window.__gittune.logs.some((entry) =>
            String(entry.args[0]).includes("放弃本次写入"),
          ),
        ),
      )
      .toBe(true);

    const result = await page.evaluate(() => ({
      mutations: window.__gittune.requests.filter(
        (request) => request.kind === "mutation",
      ),
      remoteStatus: window.__gittune.remoteStatus,
    }));
    expect(result.mutations).toHaveLength(0);
    expect(result.remoteStatus).toBeNull();
  });

  test("失败重试等待期间切换账号，旧账号不应再收到歌名", async ({
    gittune: page,
  }) => {
    await page.evaluate(() => {
      const state = window.__gittune;
      state.holdRetries = true;
      state.failNextMutation = true;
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

    const countAccountAMutations = () =>
      page.evaluate(
        () =>
          window.__gittune.requests.filter(
            (request) =>
              request.kind === "mutation" &&
              String(request.headers.Authorization || "").includes(
                "ghp_account_a",
              ),
          ).length,
      );

    // 等到旧账号首次写入失败、重试定时器被扣住；此前不会发生下一次重试。
    await expect.poll(countAccountAMutations).toBe(1);
    await expect
      .poll(() => page.evaluate(() => window.__gittune.heldRetries.length))
      .toBe(1);

    await page.evaluate(() => {
      const state = window.__gittune;
      state.settings.githubToken = "ghp_account_b";
      state.settingListeners.githubToken.forEach((callback) => callback());
    });
    // 换号完成后释放重试：旧账号必须取消，不得重发歌曲信息。
    await page.evaluate(() => {
      const state = window.__gittune;
      state.holdRetries = false;
      state.heldRetries.splice(0).forEach((release) => release());
    });

    await expect
      .poll(() =>
        page.evaluate(() =>
          window.__gittune.logs.some((entry) =>
            String(entry.args[0]).includes("放弃本次写入"),
          ),
        ),
      )
      .toBe(true);
    // 新账号应正常写入；旧账号的等待结束后必须放弃，而不是重发歌曲信息。
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__gittune.remoteStatus &&
            window.__gittune.remoteStatus.message,
        ),
      )
      .toBe("Listening 晴天 - 周杰伦");

    const result = await page.evaluate(() => {
      const songMutations = window.__gittune.requests.filter(
        (request) =>
          request.kind === "mutation" &&
          request.payload.variables &&
          typeof request.payload.variables.message === "string",
      );
      const accountA = songMutations.filter((request) =>
        String(request.headers.Authorization || "").includes("ghp_account_a"),
      );
      const accountB = songMutations.filter((request) =>
        String(request.headers.Authorization || "").includes("ghp_account_b"),
      );
      return {
        firstMutationAuth: (window.__gittune.requests.find(
          (request) => request.kind === "mutation",
        )?.headers || {}).Authorization,
        accountASongMutations: accountA.length,
        accountBSongMutations: accountB.length,
        accountAMutationMessages: accountA.map(
          (request) => request.payload.variables.message,
        ),
        remoteStatus: window.__gittune.remoteStatus,
      };
    });

    expect(result.firstMutationAuth).toBe("Bearer ghp_account_a");
    // 旧账号只有那次失败的尝试带歌名；重试被释放前已换号，不得再发送。
    expect(result.accountASongMutations).toBe(1);
    expect(result.accountAMutationMessages).toEqual(["Listening 晴天 - 周杰伦"]);
    expect(result.accountBSongMutations).toBe(1);
    expect(result.remoteStatus.message).toBe("Listening 晴天 - 周杰伦");
  });
});
