# canvas-tool 规格与架构

版本：`0.1.0`  
依据：当前源码、`skills/canvas/SKILL.md` 和测试  
日期：2026-12-29

## 1. 目标

canvas-tool 是宿主无关的报告渲染工具。Agent 或命令行提交一份结构化 JSON 文档，工具校验后生成可独立打开的交互 HTML 页面。

同一份核心实现接到 OpenCode 1.x、OpenCode 2.x、suite-code、Codex、Claude Code，以及其他支持 MCP stdio 的宿主。宿主只负责注册工具、提供技能说明，以及决定页面在哪里打开。

适合分析、审计、对比、看板和数据汇总。代码修改、短答复、需要实时刷新或自由布局的界面不在范围内。

## 2. 总体架构

```mermaid
flowchart TB
  subgraph hosts["宿主"]
    OC1["OpenCode 1.x 和 suite-code"]
    OC2["OpenCode 2.x"]
    CX["Codex"]
    CL["Claude Code 和 Desktop"]
    MCPHost["其他 MCP 宿主"]
    CLI["命令行"]
  end

  subgraph adapters["适配层"]
    V1["OpenCode v1 插件"]
    V2["OpenCode v2 插件"]
    MCPSvr["MCP 服务"]
    CLIEntry["命令行入口"]
  end

  subgraph core["核心"]
    Tools["工具定义"]
    Schema["文档校验"]
    Store["本地存储"]
    Render["HTML 渲染"]
    Open["打开页面"]
    Skill["技能说明"]
  end

  Disk["本机 Canvas 目录"]
  Page["自包含 HTML"]

  OC1 --> V1
  OC2 --> V2
  CX --> MCPSvr
  CL --> MCPSvr
  MCPHost --> MCPSvr
  CLI --> CLIEntry
  V1 --> Tools
  V2 --> Tools
  MCPSvr --> Tools
  CLIEntry --> Tools
  CLIEntry --> MCPSvr
  Tools --> Schema
  Tools --> Store
  Store --> Render
  Store --> Disk
  Render --> Page
  Tools --> Open
  Open --> Page
  V1 --> Skill
  V2 --> Skill
```

分层原则：

- `src/core` 不依赖任何宿主 SDK。
- 适配层只做工具注册、技能注入、结果格式转换。
- Codex 与 Claude 共用 `src/mcp.ts`，不各自实现工具逻辑。
- 页面是静态文件。打开后不访问网络，也不回读存储目录。

## 3. 数据流

```mermaid
sequenceDiagram
  participant Agent as "Agent 或命令行"
  participant Host as "宿主适配"
  participant Tools as "工具层"
  participant Schema as "文档校验"
  participant Store as "本地存储"
  participant Disk as "本机目录"
  participant View as "浏览器或宿主预览"

  Agent->>Host: 提交 Canvas 文档
  Host->>Tools: 执行创建
  Tools->>Schema: 校验文档
  alt 校验失败
    Schema-->>Agent: 返回字段错误，不写文件
  else 校验通过
    Tools->>Store: 保存文档
    Store->>Disk: 写入 JSON 和 HTML
    Store-->>Tools: 返回编号和路径
    Tools->>View: 打开页面
    Tools-->>Agent: 返回元数据和打开结果
  end
```

更新走同一条校验和渲染路径。`canvas_update` 替换整份文档，ID、HTML 路径和创建时间保持不变，只刷新 `updatedAt` 和文件内容。

读取和列出只读存储，不打开页面。`canvas_open` 根据 ID 找回已有 HTML，再交给打开回调。

## 4. 文档规格

文档由 `src/core/schema.ts` 的 `CanvasDocument` 定义。标题和至少一个块必填。

```json
{
  "title": "构建质量周报",
  "description": "一到两句结论，可用 **粗体** 和 `代码`。",
  "source": "数据来源与时间范围",
  "blocks": []
}
```

| 字段 | 规则 |
| --- | --- |
| `title` | 去掉首尾空白后非空 |
| `description` | 可选。页面副标题 |
| `source` | 可选。来源说明 |
| `blocks` | 至少一个顶层块 |

### 4.1 块类型

顶层块可以是叶子块、`grid` 或 `tabs`。`grid` 的每一列和 `tabs` 的每个面板只接受叶子块，不能再嵌套 `grid` 或 `tabs`。

| type | 必填 | 可选 | 渲染 |
| --- | --- | --- | --- |
| `heading` | `text` | | 二级标题 |
| `text` | `text` | `muted` | 段落；`muted` 用次要文字色 |
| `callout` | `text` | `title`、`tone` | 左侧色条提示 |
| `stats` | `items`（至少 1 项） | 每项 `tone` | 指标卡。`value` 为字符串或数字，`label` 为字符串 |
| `table` | `columns`（至少 1 列）、`rows` | `title` | 可排序表格。每行单元格数必须等于列数 |
| `chart` | `kind`、`title`、`labels`（至少 1 个）、`series`（至少 1 条） | `unit` | 柱状图或折线图。每条系列的数值个数必须等于标签数 |
| `list` | `items`（至少 1 项） | `ordered` | 无序或有序列表 |
| `code` | `text` | | 等宽代码块，不做语法高亮 |
| `grid` | `columns`（至少 1 列，每列至少 1 个叶子块） | | 并排分栏，窄屏改为上下排列 |
| `tabs` | `tabs`（至少 1 个，每个含 `label` 和至少 1 个叶子块） | | 标签切换，默认显示第一项 |

`tone` 只能是 `neutral`、`info`、`success`、`warning`、`danger`。用于结果和状态。

`text`、`callout`、`list` 和表格单元格支持 `**粗体**` 与 `` `代码` ``。其他 Markdown 原样显示。

表格里需要排序的数字应写成 JSON 数字。整列都是数字时，该列右对齐并按数值排序；否则按文本排序。

图表 `kind` 只能是 `bar` 或 `line`。有单位时写入 `unit`，图标题和悬停提示都会带上。

### 4.2 校验

创建和更新都先跑同一套校验。失败时不写文件，并返回具体原因，例如表格行单元格数不对、图表系列长度不对、ID 格式非法。

对外公布的 JSON Schema 把 `oneOf` 改写成 `anyOf`，因为部分模型对 `oneOf` 支持不好。运行时仍按判别联合校验。

### 4.3 内容约定

技能说明要求 Agent：

1. 先收集真实数据，再写入文档。页面不会再取数。
2. 先给结论，再给关键数字，再给证据。
3. 多个同一主题的视图用 `tabs`，需要对照的图用 `grid`。
4. 空表和没有内容的块不要放进文档。
5. 回复里用一两句说明主要发现，并指出 Canvas 位置，不把整页内容再复述一遍。

## 5. 渲染规格

`renderCanvas()` 把文档 JSON 嵌入 `src/core/view.html`，生成一个 HTML 文件。文档中的 `<` 会转成 `\u003c`，避免提前结束数据节点。

页面约束：

- 单文件，样式和脚本都内联。
- CSP：`default-src 'none'`，只允许内联脚本和样式。
- 跟随系统浅色或深色主题。
- 内容最大宽度 1040px。
- 分栏在窄宽度下自动折行。
- 图表按容器宽度重绘，窗口变化后轴标签保持可读。

交互只有三种：

| 交互 | 行为 |
| --- | --- |
| 表格排序 | 点击表头切换升序、降序、恢复原序。刷新后回到原序 |
| 标签切换 | 点击标签显示对应面板 |
| 图表悬停 | 显示该标签下各系列的数值 |

页面不提供筛选、联动、导出、编辑和自动刷新。数据在生成时写入，之后保持不变，直到再次 `canvas_update`。

## 6. 工具规格

五个工具由 `createTools()` 生成，CLI、MCP 和各宿主适配共用。

| 工具 | 输入 | 只读 | 结果 |
| --- | --- | --- | --- |
| `canvas_create` | `{ canvas }` | 否 | 元数据，并尝试打开页面 |
| `canvas_read` | `{ id }` | 是 | 元数据和完整文档 |
| `canvas_update` | `{ id, canvas }` | 否 | 更新后的元数据 |
| `canvas_list` | `{}` | 是 | 按 `updatedAt` 从新到旧排列 |
| `canvas_open` | `{ id }` | 否 | 元数据，并再次尝试打开 |

元数据字段：

| 字段 | 含义 |
| --- | --- |
| `id` | `cv_` 加 12 位十六进制 |
| `title` | 当前文档标题 |
| `filePath` | HTML 绝对路径 |
| `url` | `file://` 地址 |
| `createdAt` / `updatedAt` | ISO 时间 |
| `opened` | 仅 create / open 返回。打开成功为 `true` |

打开失败不会让工具调用失败，结果里 `opened` 为 `false`。调用方应把 `filePath` 告诉用户。

没有删除工具。非法 ID 直接拒绝，避免路径穿越。

### 6.1 打开策略

`createTools({ directory, open })`：

- `open` 省略：默认用系统程序打开 HTML。Windows 用 `explorer.exe`，macOS 用 `open`，其他系统用 `xdg-open`。
- `open: false` 或环境变量 `CANVAS_OPEN=none`：不打开，`opened` 为 `false`。
- `open` 为函数：由宿主自己展示，例如 suite-code 的 IDE 内预览。

### 6.2 命令行

```text
canvas-tool mcp
canvas-tool create <file.json> [--open]
canvas-tool read <id>
canvas-tool update <id> <file.json>
canvas-tool list
canvas-tool open <id>
```

`create` 默认不打开浏览器，只有带 `--open` 才打开。无命令或 `mcp` 时启动 MCP 服务。JSON 文件允许带 BOM。

## 7. 存储规格

默认目录是用户主目录下的 `.canvas-tool`。`CANVAS_DIR` 或 `createTools({ directory })` 可以改掉它。

每个 Canvas 对应两个文件：

```text
<dir>/cv_0123456789ab.json
<dir>/cv_0123456789ab.html
```

JSON 保存 `id`、`createdAt`、`updatedAt` 和完整 `canvas` 文档。HTML 是渲染结果。列表只扫描符合 `cv_[0-9a-f]{12}.json` 的文件。

存储是本机目录，没有锁、没有版本历史、没有跨机器同步。并发写同一个 ID 时，后写入的内容覆盖先写入的内容。

## 8. 模块职责

| 路径 | 职责 |
| --- | --- |
| `src/core/schema.ts` | 文档类型、表格和图表长度校验、JSON Schema 的 `anyOf` 改写 |
| `src/core/render.ts` | 把文档嵌入 HTML 模板 |
| `src/core/view.html` | 页面样式和结构 |
| `src/browser/view.ts` | 页面渲染和交互入口 |
| `src/core/store.ts` | ID 生成、读写、列表 |
| `src/core/tools.ts` | 五个工具的输入校验、执行和结果格式 |
| `src/core/open.ts` | 用系统程序打开本地文件 |
| `src/core/skill.ts` | 从 `skills/canvas/SKILL.md` 解析技能元数据和正文 |
| `src/mcp.ts` | stdio 上的 MCP 服务 |
| `src/cli.ts` | 命令行入口 |
| `src/index.ts` | 给宿主嵌入用的公开导出 |
| `src/adapter/opencode` | OpenCode 1.x、2.x、suite-code |
| `src/adapter/codex` | Codex 插件和本地 marketplace |
| `src/adapter/claude` | Claude Code 插件和本地 marketplace |
| `skills/canvas/SKILL.md` | 各宿主共用的使用说明 |

`src/index.ts` 导出 `createTools`、`createStore`、`renderCanvas`、`CanvasDocument`、`serveMcp`、`openInBrowser`、`skill` 和 `createV1Tools`。宿主可以只拿工具，自己决定展示面。

## 9. 宿主接入

每个宿主只选一种接入方式，避免工具重复注册。

```mermaid
flowchart LR
  Core["工具核心"]
  V1["OpenCode 1.x 插件"]
  Suite["suite-code 插件目录"]
  V2["OpenCode 2.x 插件"]
  MCP["MCP 服务"]
  Codex["Codex"]
  Claude["Claude"]
  Other["其他 MCP 宿主"]
  Core --> V1
  V1 --> Suite
  Core --> V2
  Core --> MCP
  MCP --> Codex
  MCP --> Claude
  MCP --> Other
```

### 9.1 OpenCode 1.x

入口是 `dist/adapter/opencode/v1/index.js` 的默认导出。加载后：

- 注册五个工具，参数模式使用 zod shape。
- 把技能写到系统临时目录 `canvas-tool-skills/canvas/SKILL.md`，并追加到 `config.skills.paths`。
- 工具结果是 JSON 文本。若结果含 `filePath`，通过 `context.metadata` 附带 `metadata.canvas.{id,filePath}`。

`createV1Tools()` 可以并入已有插件的 `tool` 表。

### 9.2 suite-code

构建产物是 `dist/adapter/opencode/suite-code`，入口为 `src/index.js`，内容与 OpenCode 1.x 插件相同。复制到 `resources/opencode/plugin/canvas` 后，在 `plugin` 列表加入 `./plugin/canvas`。

宿主若要在 IDE 内打开，读取 `metadata.canvas.filePath`，交给现有的 `openPreviewFile(filePath, true)`。当前工具本身仍按默认策略打开系统浏览器，IDE 内预览需要 suite-code 侧接线。

### 9.3 OpenCode 2.x

入口是 `dist/adapter/opencode/v2/index.js`。`setup` 时：

- 通过 `tool.transform` 注册五个工具，输入为 JSON Schema。
- 设置 `codemode: false`，避免被 Code Mode 再包一层。
- 通过 `skill.transform` 注册 `canvas` 技能。已有同名技能时不再添加。
- 返回 `{ content, metadata.canvas }`。

也可以不装插件，改用 MCP：`node dist/cli.js mcp`。

### 9.4 Codex 与 Claude

两者都启动同一份 MCP 服务：

- Codex：`dist/adapter/codex/plugin`，MCP 配置在 `.mcp.json`，技能目录 `skills/`。
- Claude Code：`dist/adapter/claude/plugin`，MCP 命令指向 `${CLAUDE_PLUGIN_ROOT}/server.mjs mcp`。
- Claude Desktop 和其他 MCP 宿主：直接运行 `node dist/cli.js mcp`。

MCP 实现是按行分隔的 JSON-RPC。支持的协议版本为 `2025-11-25`、`2025-06-18`、`2025-03-26`、`2024-11-05`。能力只声明 `tools`。工具带 `readOnlyHint`，`destructiveHint` 和 `openWorldHint` 为 `false`。

宿主可能给工具名加前缀，例如 `canvas_canvas_create`。技能说明要求使用当前会话列出的名字。

## 10. 构建

`npm run build` 清空 `dist/`，用 esbuild 打包：

| 产物 | 来源 |
| --- | --- |
| `dist/index.js` | `src/index.ts` |
| `dist/cli.js` | `src/cli.ts` |
| `dist/adapter/opencode/v1/index.js` | OpenCode 1.x 插件 |
| `dist/adapter/opencode/v2/index.js` | OpenCode 2.x 插件 |
| `dist/adapter/opencode/suite-code/` | suite-code 插件目录 |
| `dist/adapter/codex/` | Codex marketplace 与插件 |
| `dist/adapter/claude/` | Claude marketplace 与插件 |

`.html` 和 `.md` 按文本打进包内，因此插件文件可以单独复制。运行需要 Node.js 18 及以上。Codex 和 Claude 的 `server.mjs` 是 `dist/cli.js` 的副本。

## 11. 安全边界

- 页面不能发网络请求，也不能加载外部资源。
- 文档数据写入 HTML 前会转义 `<`。
- 存储只接受 `cv_` 加 12 位十六进制的 ID。
- MCP 和工具调用不执行文档中的脚本；页面脚本是固定模板，数据只作为 JSON 读取。
- 打开动作把本地 HTML 交给系统或宿主。文件内容来自已校验文档和固定渲染器。

工具不鉴权。谁能调用宿主里的工具，谁就能读写该进程可见的 `CANVAS_DIR`。

## 12. 当前边界

已具备：文档校验、本地保存、独立 HTML、五个工具、CLI、MCP，以及 OpenCode、suite-code、Codex、Claude 的适配包。

尚未纳入本规格、需要后续产品化时再补的部分：

- suite-code 读取 `filePath` 并在 IDE 内预览。
- 删除、部分更新、历史版本。
- 页面内筛选、联动和数据刷新。
- 图表长标签在窄宽度下的完整展示。当前按宽度间隔抽样显示标签，完整阶段名需要另放表格。
- 各宿主上的真实模型端到端试用。

## 13. 扩展点

新增展示面时，传入自己的 `open` 回调即可，不必改渲染器。

新增宿主时，优先复用 MCP。只有宿主必须走原生插件 API 时，才在 `src/adapter` 下增加目录，并继续调用 `createTools()`。

新增块类型时，同时改 `schema.ts`、`view.html` 和 `skills/canvas/SKILL.md`。`grid` 和 `tabs` 的子块集合也要一起更新，否则新块不能放进分栏或标签页。
