# 工程检查、版本比较与 IDE 联调

## 用实际项目生成报告

在本仓库运行 `npm run demo:engineering`。示例编译后执行 test/canvas.test.ts，解析 Node 测试事件，读取 src 内部 TypeScript 的静态相对导入、导出关系。独立快照在 out/engineering.html，终端输出本机实时地址。按 Ctrl+C 关闭服务。只生成快照可以用 `npm run build` 后执行 `npx tsx examples/engineering.ts`。

扫描器不分析动态导入、路径别名、纯类型引用、声明文件及第三方包。没有静态引用的入口也会显示。报告只覆盖上述核心测试文件，浏览器和 IDE 用例需分别运行。报告可能包含本地文件名和日志，分享前先核对内容。

## 两个新增的展示块

以下对象可直接放在旧文档 blocks 中，也可用 A2UI 的扩展 Block 承载。交互回传需要使用有稳定组件 ID 的 A2UI Block。

```json
{
  "type": "dependencyGraph",
  "title": "模块依赖",
  "nodes": [
    { "id": "cli", "label": "CLI", "location": "src/cli.ts:1" },
    { "id": "store", "label": "Store", "detail": "本地快照与历史" }
  ],
  "edges": [{ "from": "cli", "to": "store", "evidence": "src/cli.ts:3" }]
}
```

箭头由引用方指向依赖。支持点击节点、键盘切换、按模块定位、查看直接上下游、过滤循环、缩放和拖动。红边表示处于同一循环中的依赖。至多 150 个节点和 600 条边，节点 ID 和有向边须唯一。图数据和布局库嵌入页面，不需要访问外网。

```json
{
  "type": "testReport",
  "title": "构建测试",
  "runId": "example-1",
  "cases": [
    { "id": "unit", "name": "参数校验", "suite": "core", "status": "passed", "durationMs": 4 },
    { "id": "integration", "name": "接口回归", "suite": "api", "status": "failed", "log": "示例错误日志" }
  ]
}
```

支持 passed、failed、skipped。通过率的分母为实际通过和失败之和，全部跳过时显示横线。用例 ID 须唯一，最多 5000 条。通过套件、状态和名称筛选，展开日志和位置。切换筛选不会清除选中项，确认前会显示所有待重跑 ID。

本地服务的第四个参数或 createSuiteHost 的配置中提供独立的 rerun 回调后，失败项才可勾选。回调收到 id、revision、component、runId、selected。服务端按当前版本核验失败项及运行号。宿主按自己的允许列表执行，完成后更新运行号和用例记录。示例仅执行固定的项目核心测试文件，从初次运行得到的用例名生成精确筛选，未选项沿用上一轮结果。旧运行记录保留在画布历史中。没有 rerun 回调的宿主和只读快照不会执行测试。

## 版本对比

```powershell
node dist/cli.js history $id
node dist/cli.js compare $id 1
node dist/cli.js compare $id 1 2 out/changes.html
```

工具名为 canvas_compare，参数为 id、from 和可选 to，省略 to 时比较到当前版本。比较对用户展示的文档，不复制未绑定的模型数据。具有唯一 id 的对象数组按 ID 对齐并单独报告顺序变化，普通数组按下标比较。汇总统计覆盖所有差异，明细最多列出前 200 处，每项原值、新值超过 320 个字符会截断。CLI 导出要求新文件路径，不覆盖旧文件。比较不会增加修订号。

## 真实编辑器测试

测试脚本在 out 下生成隔离的 VS Code 测试配置和扩展，直接打包 suite-code 现有的 openPreviewFile 源文件，不改动相邻仓库。运行需要本地 VS Code 可执行文件及 suite-code 源码。

```powershell
$env:VSCODE_EXECUTABLE = Join-Path (Split-Path (Split-Path (Get-Command code).Source)) 'Code.exe'
$env:SUITE_CODE_ROOT = (Resolve-Path ../suite-code).Path
npm run test:ide
```

脚本检查离线预览标签，使用 integratedBrowser(vscode.commands) 打开实时 URL，等待页面主动请求 state。随后脚本发送源码定位事件，在真实编辑器内核对文件和行号。Chrome 端到端测试另行验证用户点击。该测试覆盖真实编辑器和 suite-code 预览函数，不包含完整 suite-code 会话、模型调用或插件安装。
