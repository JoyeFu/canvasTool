# A2Canvas 表单、任务与源码定位

## 本地运行

在项目根目录执行 `npm run demo:workflow`。首次运行需先执行 `npm ci`。打开终端输出的本机临时地址。该地址包含会话凭证，勿对外分享。

1. 不选目录直接点「预览参数」，检查必填提示。选择 src，文件数填 5，按需勾选计入空行。
2. 核对预览后点击「确认提交」。[示例宿主](../examples/workflow.ts) 只读取本仓库 src 或 test 中的 ts、html 文件。它按行数降序展示前 N 项，每个文件间隔一秒以便观察进度。
3. 点击「取消任务」，待宿主回填“已取消”后点击「重试任务」。确认运行编号变化，参数仍保留。并发版本冲突时核对最新进度再操作。
4. Ctrl+C 关闭。任务不跨进程恢复。快照和历史保存在 out/workflows。备注会进入任务标题与本地历史，不要输入敏感信息。

这个命令启动可执行统计的示例宿主。普通 CLI live 只把事件写到标准输出。独立 HTML 不提供执行按钮。MCP Apps 只在支持上下文更新时将表单内容传入对话。

## 组件契约

[完整输入](../examples/workflow.json) 使用扩展目录 `urn:a2canvas:catalog:1` 的 Block。基础目录仍只支持原有子集。

| 类型 | 数据及行为 |
|---|---|
| form | title、fields。字段名唯一，支持 text、select、checkbox 和 number。可限制 required、maxLength、options、integer、min、max。预览后变更输入需重新确认 |
| task | title、runId、state、progress、可选 detail。进度范围 0–100。queued / running 可取消，failed / cancelled 可重试。completed 不展示执行按钮 |
| review | location 写作 src/index.ts:1。用户点击只发问题 ID，适配器重新读取当前快照得到路径 |

本机事件是项目自定义回调，尚未实现 A2UI 全套双向函数协议。事件包含 id、revision、component、action 和对应参数。submit 携带 values，cancel 和 retry 携带 runId，source 携带 issueId。服务器依据当前组件校验事件，拒绝过期版本和同版本重复提交。宿主仍须独立检查业务许可和输入范围，写回使用 baseRevision 控制并发。去重只在当前服务会话有效。

## suite-code 宿主接入

[适配器](../src/adapter/opencode/suite-host.ts) 由 dist/index.js 导出。在每个可信对话内创建一份实例。仅将该对话中已授权的 Canvas 工具结果交给 open。以下回调由宿主实现。

```js
import { createSuiteHost, integratedBrowser } from "canvas-tool"

const bridge = createSuiteHost({
  workspace: workspaceRoot,
  directory: canvasDirectory,
  openPreviewFile,
  openLive: integratedBrowser(vscode.commands),
  openSource: (file, line) => revealEditorLine(file, line - 1),
  select: event => requestReviewSuggestions(event),
  handle: event => dispatchAllowedTask(event),
})
await bridge.open(toolResult.metadata)
// 对话关闭、切换工作区或权限撤销时调用
await bridge.dispose()
```

- 真实 VS Code 的独立测试步骤见 [IDE 联调](engineering.md)。
- 未传 openLive 时调用 suite-code 现有的 openPreviewFile(filePath, true)。文件预览不会创建实时服务。openLive 接收本机 HTTP 地址，需由宿主打开独立浏览器编辑器。预览禁止被 iframe 嵌套。
- 同一实例内重复打开同一 ID 会复用地址，由宿主按地址复用标签页。不要把地址写入对话记录。
- openSource 接收规范化绝对路径和从 1 开始的行号。适配器拒绝绝对路径、上级目录、解析后离开工作区的链接、二进制内容、超过 5 MB 的文件和越界行号。它只检查位置仍然存在，不判断代码是否与生成时一致。
- 没有 handle 时不启用任务或表单操作。接入已有任务系统时，宿主按可信组件和任务编号路由，不能执行文档指定的任意命令。
- `npm test` 覆盖拒绝路径、伪造输入、过期事件、重复提交和离线回退。`npm run test:browser` 使用 Chrome 操作真实文件统计示例和模拟的宿主回调。尚未将本项目安装或写入相邻的 suite-code 工程。
