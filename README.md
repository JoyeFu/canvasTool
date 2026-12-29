# canvas-tool

通用的 Canvas 渲染工具。Agent 传入结构化 JSON，工具校验后生成独立的交互 HTML 页面。可接入 OpenCode（含 suite-code）、Codex 和 Claude。

规格和架构见 [DESIGN.md](DESIGN.md)。

```text
src/
  core/        文档格式、渲染、存储、工具定义，不依赖任何宿主
  mcp.ts       Codex、Claude 等共用的 MCP 服务
  adapter/
    opencode/  OpenCode 1.x、2.x 和 suite-code
    codex/     Codex 插件
    claude/    Claude Code 插件
  cli.ts       命令行入口
skills/canvas/ 各宿主共用的使用说明
examples/      示例文档
```

## 构建

```powershell
npm install
npm run build
npm test
```

产物都在 `dist/`，每个入口都已打包依赖。各宿主的接入包在 `dist/adapter/opencode`、`dist/adapter/codex` 和 `dist/adapter/claude`。

## 工具

| 工具 | 作用 |
| --- | --- |
| `canvas_create` | 创建并打开 Canvas |
| `canvas_read` | 读取 Canvas 元数据和文档 |
| `canvas_update` | 原地替换文档 |
| `canvas_list` | 列出已保存的 Canvas |
| `canvas_open` | 再次打开 Canvas |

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
