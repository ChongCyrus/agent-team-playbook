# dsh-go 手机原生界面

> **状态：已并入主包（1.37.0 起）。** 这里不再有独立插件。

原生界面现在是主包的一部分，装一次市场版就有两个界面：

| 界面 | 入口 | 由什么提供 |
|---|---|---|
| Web / 桌面端 | 首页 chip（含参数设置菜单）+ 对话中输入框下方常驻入口 + 设置面板 + 冲突/面板弹窗 | `client.js`（`dsh.client`） |
| dsh-go 手机原生 | 输入框上方「协作规程」胶囊 + 两个面板 | `lib/dshgo.js`（`package.json` 的 `dshGo` 清单） |
| 命令（所有界面） | `/atp …` | `lib/index.js`（`dsh.bundle`） |

三个界面共用同一套后端逻辑：冲突比对在 `lib/install.js`，执行都走 `/atp` 命令。

## 为什么合并

之前原生界面是独立包 `local-atp`，问题有两个：

1. 市场用户装主包拿不到手机入口，得手动装第二个包；
2. 原生面板依赖主插件提供的服务，主插件缺失时显示「未就绪」。

合并后没有跨包依赖，也不需要用户装两次。

## 验证

```bash
npm run check:dshgo        # 用 App 桥接自己的校验器检查所有按钮的效果
node "$DSH_HOME/skills/dsh-go-plugin/kit/bin/check.mjs" . --load   # 视图能否被 App 画出来
```

> 改了 `lib/` 代码后，需在 App 的「引擎」页重启引擎；只改 `package.json` 清单会自动重读。
