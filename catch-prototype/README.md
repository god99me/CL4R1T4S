# 接住 (Catch) — 可运行原型

把「随手截图 → AI 抠成清单 → 送去干活」这条闭环做成一个真能跑的最小原型。

- **扔进来**:粘贴一段文本(小红书文案 / 会议记录 / 公众号片段),或上传一张截图。
- **抠活**:调用 Claude 视觉/文本能力,把内容解析成结构化卡片(工具 / 项目 / idea / 待办 / 知识),自动补上 star、官网、截止日期等。
- **送去干活**:项目卡点「送去 Claude Code」——后端会**真的** `git clone` 这个 repo、读 README、列出文件树,并生成一条可直接运行的 `claude` 命令。

这是 concept 验证用的原型,不是生产代码。**零依赖**,只需要 Node 18+,不用 `npm install`。

## 运行

```bash
node server.js
# 打开 http://localhost:5178
```

默认走**内置 mock**(不需要任何 key),「粘贴文本」流程完整可玩:
识别 GitHub repo、常见工具、会议待办、idea 都能抠出来,项目卡的 clone + 命令生成是真的。

## 接入真实视觉解析(可选)

设置 API key 后,上传截图也能真解析:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
export CATCH_MODEL=claude-sonnet-5   # 可选,默认 claude-sonnet-5
node server.js
```

右上角状态灯会从「mock 模式」变成「真解析」。

## 这版原型验证了什么

原始痛点里最不确定的两件事,这里都能亲手试:

1. **抠得活吗?** —— 一坨非结构化内容,能不能稳定变成能点的卡片。
2. **递得出去吗?** —— 一个刷到的 repo,能不能零搬运地直接送到「跑起来」的下游(Claude Code)。

## 结构

```
server.js          零依赖 HTTP 服务:/api/parse(解析) /api/handoff(clone+命令) /api/status
public/            前端(纯静态,和产品 demo 同一套青绿视觉)
  index.html
  app.js
  style.css
workspace/         handoff 真 clone 下来的仓库(已 gitignore)
```

## 已知边界

- 容器/受限网络下 `git clone` 可能失败,此时命令照样生成,可在自己电脑上跑。
- 无 key 时无法离线 OCR 图片,请用「粘贴文本」体验完整链路。
- 下游目前只接了 Claude Code 一条;Codex、Obsidian、Notion、待办清单同理可加。
