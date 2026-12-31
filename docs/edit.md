# S17 发布说明评审

## 本机试用

在项目根目录执行以下 PowerShell 命令。

```powershell
npm run build
$report = node dist/cli.js start examples/edit.json | ConvertFrom-Json
node dist/cli.js live $report.id --edit
```

打开终端输出的本机链接。点击摘要旁的“局部编辑”，在原文中划选“所有用户”，输入“首批 10% 的用户”，点击“预览修改”。核对高亮的片段后确认写入。取消或关闭对话框会保留原版本。

页面顶部可以撤销、重做本次会话最近一次编辑。每次操作均生成新修订。其他写入发生后，旧预览和旧撤销操作会被拒绝。更早版本可通过 canvas_history、canvas_compare、canvas_restore 查看和恢复。

编辑链接仅供本机使用，持有链接的本机用户可写入。按 Ctrl+C 结束前台服务。默认 live、只读预览和离线 HTML 均不开启编辑。Node.js 调用时将第五个参数设为 `{editable:true}`，例如 `serveCanvas(id, onSelect, directory, {}, {editable:true})`。

## Agent 局部改写

1. 用 canvas_read 获取 revision 和组件 id。由用户或 Agent 提供替换文本。
2. 调用 canvas_preview_edit。示例中的 id 需替换为实际值。

```json
{
  "id": "cv_0123456789ab",
  "revision": 1,
  "component": "summary",
  "original": "所有用户",
  "replacement": "首批 10% 的用户"
}
```

3. 比较返回的 before 与 after。预览不保存文件。获得确认后，将返回的 apply 对象原样交给 canvas_apply。相同请求可安全重试。出现版本冲突时重新读取并预览。
4. CLI 可使用 `node dist/cli.js edit request.json` 预览，再将 apply 对象保存为 JSON 并执行 `node dist/cli.js apply apply.json`。

## 支持范围

- 每次替换单个可见组件的一段连续原文。重复片段须传 start，按原始字符串从零开始计数 UTF-16 码元。Markdown 和代码按源文编辑。
- 支持基础 Text 以及扩展 Block 的 text、heading、markdown、code、callout 和 details 正文。原文须非空。已绑定字段使用 updateDataModel，字面量使用 updateComponents。
- 共享绑定、路径重叠或影响其他字段的变更会被拒绝。此时请核对全部相关组件后另行设计 A2UI 更新。
- 尚未支持跨组件选区、多人批注或在浏览器内直接调用模型。
