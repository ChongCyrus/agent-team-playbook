# dsh-go 原生界面插件

`local-atp/` 是给 **dsh-go 手机 App 原生界面**用的小插件（不是 Cordis bundle）：输入框上方加「协作规程」胶囊，点开是原生面板，按钮直接执行 `/atp` 命令。

## 为什么另做一份

浏览器半身（仓库根的 `client.js`）只在 Web / 桌面端加载；dsh-go 原生界面不加载它。所以手机上的入口改用 App 的插件桥：

| 界面 | 入口 | 实现 |
|---|---|---|
| Web / 桌面端 | 首页 chip + 设置面板 | `client.js`（Cordis client half） |
| dsh-go 原生 | 输入框上方胶囊 + 原生面板 | `dsh-go/local-atp`（App 插件桥） |

两者的动作都落到同一条 `/atp` 命令上，不重复实现安装逻辑。

## 安装

```bash
# 1. 放到 App 的插件目录（引擎重置会保留）
P="${DSH_HOME:-$HOME/.dsh}/dsh-go/plugins/local-atp"
mkdir -p "$(dirname "$P")" && cp -r dsh-go/local-atp "$P"

# 2. 自查（--load 会在隔离环境里加载代码并校验视图）
node "${DSH_HOME:-$HOME/.dsh}/skills/dsh-go-plugin/kit/bin/check.mjs" "$P" --load

# 3. 装进当前 profile（装的是链接，目录不能删）
dsh plugin --profile web add "$P"
```

改了 `lib/` 里的代码后，需要在 App 的「引擎」页重启引擎才生效；只改 `package.json` 清单会自动重读。
