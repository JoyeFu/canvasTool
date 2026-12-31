# 发布评审、模板和 PDF

## 生成示例

在项目根目录安装依赖并构建。下面命令适用于 PowerShell，默认把产物写入本机画布存储目录。

```powershell
npm ci
npm run build
node dist/cli.js template
$report = node dist/cli.js create examples/release.json | ConvertFrom-Json
$report.filePath
node dist/cli.js pdf $report.id
```

[发布评审示例](../examples/release.json) 包含模拟发布排期、四端验证矩阵和两版接口响应。示例仅供试用，不代表项目的实际测试结果。

## 组件

| 块 | 使用方法 | 限制 |
|---|---|---|
| gantt | 选择任务查看负责人、起止日、进度、前置和后续任务，点击关联任务继续查看 | 日期为 YYYY-MM-DD，包含首尾日。单日任务占一天。最多 200 个任务，依赖不能成环。只展示已给定的日期，不自动调整工期 |
| heatmap | 选择矩阵单元格核对行、列、数值和单位 | 行列标签分别唯一，最多 80 × 80，null 表示缺数据，零参与色阶。颜色表示数值大小，不判定质量好坏 |
| api | 展示 method、path、status、可选请求体和响应体。提供 previous 时自动比较前后两份响应 | request、response、previous 都是 JSON 字符串。按 JSON Pointer 展示字段变化，数组按下标比较。未发起网络请求，也不推断接口契约 |
| jsonTree | 输入 title 和序列化 JSON 字符串 json，支持折叠、展开、按字段名或值检索 | 每份 JSON 不超过 25 万字符、5000 个节点、24 层嵌套 |

## 模板和工具

canvas_template 不传参数时返回目录，传 name 时返回独立的文档副本，不创建文件。模板有 weekly 周报、architecture 架构、release 发布、review 审查、testing 测试、comparison 对比和 dashboard 看板。调用方可替换数据后将返回文档作为 canvas_create 的 canvas 参数。

canvas_export_pdf 只接受已保存的画布 id。返回 revision、filePath、url 和 bytes。每次输出新文件，不增加修订号。导出使用磁盘当前修订的渲染快照，在离线无头浏览器中重新排版，包含所有标签、表格行、用例、详情和 JSON 子项。导出不读取当前浏览器里的筛选、排序、草稿及临时截图标注。长表格会自动分页。页面过宽或单个组件很大时，应拆分列或分组后核对输出。

PDF 要求本机有 Chrome，或通过 `$env:CANVAS_BROWSER='msedge'` 使用 Edge。单独复制的宿主适配包须能从所在 Node.js 环境加载 playwright-core。常规 HTML、CLI 创建和 MCP 工具注册均不需要启动浏览器进程。

**注意**　PDF 遵守显式 table 的 [exportColumns 列限制](data-export.md)，标题、来源及其他组件中的重复数据仍需单独核对。完整导出可能包含折叠字段和未选中的标签。文档和历史会保留输入数据，发布前应先删除凭据、隐私字段和内部地址。不要把本机 PDF 路径当作跨主机共享链接。

## A2UI

按 [官方基础目录](https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json) 扩展 v1.0 子集。Card.child 为单个组件 ID，List.children 为静态 ID 数组，direction 为 vertical 或 horizontal。Divider.axis 使用相同方向。Tabs.tabs 为非空的 title 和 child 对象数组。标题和 Text.text 可绑定数据路径。Text.variant 支持 body 和 caption。

动态列表模板、权重、全量对齐属性和完整函数 RPC 尚未实现。通过 canvas_capabilities 检查当前可用组件。A2Canvas 自有块使用 urn:a2canvas:catalog:1 的 Block。已有的单 Surface、组件数量和数据大小限制继续生效。

## 测试

`npm test` 检查模板副本隔离、循环依赖、矩阵尺寸、JSON 深度和协议引用。运行 `npm run test:browser` 检查窄屏布局、交互、离线打印、标签页更新与焦点保持。
