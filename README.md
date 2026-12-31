# A2Canvas · canvas-tool

Agent 用结构化 JSON 创建可离线打开的 HTML 报告，也可以通过 A2UI 1.0 子集持续更新同一张画布。支持 CLI、OpenCode（含 suite-code）、Codex 和 Claude。当前提供 17 个工具，宿主内嵌、事件回传和编辑能力取决于接入方式。

## 快速开始

建议使用 Node.js 22 或 24。在仓库根目录运行以下 PowerShell 命令。

```powershell
npm ci
npm run build
node dist/cli.js create examples/architecture.json --open
```

需要增量更新或选区评审时，创建一张 A2UI 画布。

```powershell
node dist/cli.js capabilities
$report = node dist/cli.js start examples/a2canvas.json | ConvertFrom-Json
$report.id
node dist/cli.js live $report.id --edit
```

打开终端输出的本机地址，按 Ctrl+C 停止服务。地址包含会话凭证，请勿公开。磁盘 HTML 是保存时的快照，重新打开实时会话需使用原 ID 和相同的存储目录。

| 任务 | 创建 | 后续修改 |
|---|---|---|
| 独立报告、图表、看板 | `canvas_create` 接收 `canvas.title` 和 `canvas.blocks` | `canvas_update` 替换整份文档 |
| 持续更新、选区编辑、建议评审 | `canvas_start` 接收 `title` 和 `messages` | `canvas_apply` 提交消息批次，携带 `baseRevision` 和 `requestId` |

## 文档导航

- [当前实现与可复现实例](docs/implementation.md) · [Agent 输入格式](skills/canvas/SKILL.md) · [17 个工具](#工具)
- [26 个场景与业界对标](docs/A2Canvas.md) · [104 项原始验收要求](docs/A2Canvas-backlog.md) · [当前覆盖与缺口](docs/coverage.md)

## 项目结构

```text
src/
  browser/     浏览器组件、交互与页面入口
  core/        文档格式、渲染、存储、工具定义，不依赖任何宿主
  mcp.ts       Codex、Claude 等共用的 MCP 服务
  adapter/
    opencode/  OpenCode 1.x、2.x 和 suite-code
    codex/     Codex 插件
    claude/    Claude Code 插件
  cli.ts       命令行入口
skills/canvas/ 各宿主共用的使用说明
examples/      示例文档和 TypeScript 脚本
scripts/       构建、测试和报告脚本
```

## TypeScript 开发规范

手写程序使用 `.ts`，类型声明使用 `.d.ts`。运行 `npm run typecheck` 检查 src、scripts、examples 和 test。示例从构建产物加载打包后的页面资源，首次运行前执行 `npm run build`。

浏览器入口位于 [view.ts](src/browser/view.ts)，[HTML 模板](src/core/view.html) 保留页面结构、样式和数据占位符。构建时 esbuild 将 TypeScript 编译为可嵌入离线页面的 JavaScript。dist 下的 JS、MJS 和测试临时目录中的 CJS 均为生成文件。

## A2UI 局部编辑

执行 `node dist/cli.js live <id> --edit` 开启选区修改、差异预览、撤销与重做。[评审示例和 Agent 调用](docs/edit.md)

在编辑模式下打开“批注与建议”可查看待处理和已处理事项。试用预置建议可运行 `npx tsx examples/review.ts`。详见[异步评审说明](docs/review.md)。

## 表格导出

打开 [回归测试示例](examples/export.json) 生成的画布，点击“导出数据”可选择行范围和字段，预览后下载 Excel 或 CSV。Agent 还可生成独立表格 HTML。详见 [导出流程与字段限制](docs/data-export.md)。

## 模板与 PDF 导出

运行 `node dist/cli.js template` 列出 7 种模板，用 `node dist/cli.js template release` 读取发布评审示例。创建后执行 `node dist/cli.js pdf <id>` 导出保存版本的 A4 PDF。参见 [发布评审、模板和 PDF](docs/release.md)。

## 体验与性能检查

运行 `npm run demo:insights`，可在本机体验多视口截图对比、标注导出、性能分位数、执行轨迹回放和配置审批。示例只记录决定。构建后单独运行 `npx tsx examples/insights.ts` 可生成离线文件 `out/insights.html`。详见 [截图、性能、轨迹和审批](docs/insights.md)。

## 工程检查

运行 `npm run demo:engineering` 生成模块依赖图和核心测试报告，打开终端输出的本机地址。只需离线文件时可在构建后运行 `npx tsx examples/engineering.ts`，报告位于 `out/engineering.html`。详见 [工程检查、版本比较与 IDE 验证](docs/engineering.md)。

## 试用交互任务

安装依赖后运行 `npm run demo:workflow`，打开终端输出的本机地址。选择 src 或 test 目录，填入要展示的文件数，预览并提交。页面会回填行数统计，支持取消和重试。按 Ctrl+C 关闭服务。详见 [工作流与 suite-code 接入](docs/workflow.md)。

## 构建

```powershell
npm install
npm run build
npm test
```

产物都在 `dist/`，核心及浏览器渲染依赖已打包。PDF 导出还需 Node.js 环境可解析 playwright-core，且本机安装 Chrome 或 Edge。各宿主的接入包在 `dist/adapter/opencode`、`dist/adapter/codex` 和 `dist/adapter/claude`。

## 工具

| 工具 | 作用 |
| --- | --- |
| `canvas_create` | 创建并打开 Canvas |
| `canvas_read` | 读取 Canvas 元数据和文档 |
| `canvas_update` | 原地替换由 canvas_create 创建的文档 |
| `canvas_list` | 列出已保存的 Canvas |
| `canvas_open` | 再次打开 Canvas |
| `canvas_capabilities` | 查询 A2UI 消息子集和组件目录 |
| `canvas_start` | 新建 A2UI 画布 |
| `canvas_reviews` | 读取批注、建议、回复及处理历史 |
| `canvas_review` | 提议、回复、解决、重新打开、接受或拒绝 |
| `canvas_preview_edit` | 预览文本选区替换，生成可交给 canvas_apply 的 A2UI 消息 |
| `canvas_apply` | 按版本批量更新 A2UI 画布 |
| `canvas_template` | 列出或读取独立模板副本 |
| `canvas_export_data` | 列出表格、预览字段和行数，按修订号导出 XLSX、CSV 或单表 HTML |
| `canvas_export_pdf` | 将已保存的修订导出为新的 PDF 文件 |
| `canvas_history` | 列出修订版本 |
| `canvas_compare` | 对比两个版本的展示字段，默认比较到最新版本 |
| `canvas_restore` | 从历史版本创建新修订 |

文件默认保存在 `~/.canvas-tool`。用 `CANVAS_DIR` 改存储目录，用 `CANVAS_OPEN=none` 关闭自动打开浏览器。

## 接入

每个宿主选一种方式接入，避免工具重复注册。

### suite-code

把 `dist/adapter/opencode/suite-code` 复制到 `resources/opencode/plugin/canvas`，并在 `resources/opencode/opencode.json` 的 `plugin` 列表中加入：

```json
"./plugin/canvas"
```

如果要并入已有插件，调用 `createV1Tools()` 后把它展开到 `tool` 中。

工具结果的 `metadata.canvas.filePath` 是页面路径。suite-code 宿主可以读取它，交给现有的 `openPreviewFile(filePath, true)` 在 IDE 内打开。

### OpenCode 2.x

```json
{ "plugins": ["D:/code2027/canvas-tool/dist/adapter/opencode/v2"] }
```

也可以用 MCP：

```json
{
  "mcp": {
    "servers": {
      "canvas": { "type": "local", "command": ["node", "D:/code2027/canvas-tool/dist/cli.js", "mcp"] }
    }
  },
  "skills": ["D:/code2027/canvas-tool/skills"]
}
```

### OpenCode 1.x

```json
{ "plugin": ["file:///D:/code2027/canvas-tool/dist/adapter/opencode/v1/index.js"] }
```

### Codex

```powershell
codex plugin marketplace add D:\code2027\canvas-tool\dist\adapter\codex
codex plugin add canvas-tool@canvas-local
```

更新代码后重新 `npm run build` 并重新安装插件。

### Claude

Claude Code 可以安装插件：

```powershell
claude plugin marketplace add D:\code2027\canvas-tool\dist\adapter\claude
claude plugin install canvas-tool@canvas-local
```

也可以只在当前会话加载：`claude --plugin-dir D:\code2027\canvas-tool\dist\adapter\claude\plugin`。

Claude Desktop 在 `claude_desktop_config.json` 中加入：

```json
{
  "mcpServers": {
    "canvas": { "command": "node", "args": ["D:/code2027/canvas-tool/dist/cli.js", "mcp"] }
  }
}
```

### 其他 MCP 宿主

启动命令是 `node dist/cli.js mcp`，使用 stdio。

## 命令行

```powershell
node dist/cli.js create examples/sample.json --open
node dist/cli.js list
```

## 嵌入自己的展示面

```js
import { createTools } from "canvas-tool"

const tools = createTools({
  open: (canvas) => showInHost(canvas.filePath),
})
```
