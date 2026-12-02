# 对外发布产物（勿随意改名）

本目录**不是**架构图的源文件目录，而是**被外部平台直接引用的发布产物**。

## 两个 `assets` 的分工

| 目录 | 内容 | 角色 | 谁引用 |
|---|---|---|---|
| `docs/assets/` | `architecture.svg` | **图源**（矢量） | README 经 jsDelivr CDN 引用；`scripts/sync-playbook.mjs` 同步进 `playbook/` 随 npm 包发布 |
| `assets/`（本目录） | `icon-180.png`、`screenshots/*.png`（中英各一张架构图） | **发布产物**（栅格） | **市场条目 `icon:`** 指向 `assets/icon-180.png`；仓库根 `screenshots.json` 指向 `assets/screenshots/*.png`（市场夜间探测读取） |

## 为什么必须两份

1. **格式需求不同**：README 用矢量 SVG（21 KB、任意缩放不糊）；市场详情页截图只收栅格图。
2. **消费方在仓库之外**：市场条目与探测逻辑在 `awesome-dsh-plugin/awesome-dsh-plugin`，
   它读的是**本仓库的绝对路径**——改名或移动 = 直接 404，而且要提 PR 去改别人仓库才能修。
3. **npm 打包边界不同**：`package.json` 的 `files` 白名单收录 `assets/`，`docs/` 不进包
   （docs 只通过 `playbook/` 副本随包发布）。

## 改图流程（顺序不能反）

```bash
# 1. 改图源（两份都要改：中文 architecture.svg、英文 architecture.en.svg）
vim docs/assets/architecture.svg
vim docs/assets/architecture.en.svg
# 2. 重新渲染展示图（尺寸固定 2480×2020，中英各一张）
python3 -c "import cairosvg;cairosvg.svg2png(url='docs/assets/architecture.svg',write_to='assets/screenshots/architecture-2480.png',output_width=2480,output_height=2020)"
python3 -c "import cairosvg;cairosvg.svg2png(url='docs/assets/architecture.en.svg',write_to='assets/screenshots/architecture-en-2480.png',output_width=2480,output_height=2020)"
# 3. 打不可变文档标签（jsDelivr 对标签解析为固定提交，@main 会被边缘节点缓存成旧版）
git tag -f playbook-v1.28 && git push origin refs/tags/playbook-v1.28
# 4. README 的图片 URL 钉到该标签（中/英两份都要改）
#    .../agent-team-playbook@playbook-v1.28/docs/assets/architecture.svg
# 5. 同步 playbook + 检查（F13–F16 会校验标签、版本与图内容是否一致）
npm run sync && npm run check
```

`npm run check` 的 **F 检查**会拦下这些静默破坏：

- `screenshots.json` 指向的文件不存在，或不是栅格图，或张数不在 1–8
- `assets/icon-180.png` 缺失、不是 PNG、不是正方形
- `docs/assets/architecture.svg` 或 `architecture.en.svg` 缺失
- 英文 README 引用了中文版图（或反之）——两份语言必须各配各的
- README 里的 jsDelivr 图片指向仓库中不存在的文件
- **F13–F16**：README 架构图必须钉 `@playbook-v<文档版本>`（不许 `@main`）、标签与文档版本一致、标签内 SVG 与当前文件一致、本地存在该标签
- `package.json` 的 `files` 漏了 `assets` 或 `playbook`

> 图标尺寸固定为 180×180；更换时保持文件名与尺寸不变，否则市场条目需要同步改（PR 在别人仓库）。
