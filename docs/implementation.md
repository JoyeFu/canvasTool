# A2Canvas 阶段实施记录

[当前能力核对与缺口](coverage.md) · [规划](A2Canvas.md) · [104 个功能组](A2Canvas-backlog.md) · [动态样例](../examples/a2canvas.json) · [离线报告](../examples/architecture.json)

[发布评审、模板和 PDF](release.md) 记录 S11 排期、S16 接口对比、S20 PDF 及 S22 模板能力。

[截图、性能、轨迹和审批](insights.md) 记录 S12、S13、S14、S21 的实现范围与演示入口。

[工程检查与 IDE 联调](engineering.md) 记录了 S06 测试报告与重跑、S10 模块依赖图、S17 版本比较的新增能力。原始清单的基线列保留穿刺版评估，下面记录本轮覆盖范围。一个场景通过部分操作测试，不代表该阶段全部验收。

| 阶段 | 本轮实现 | 仍需验证或开发 |
|---|---|---|
| M1 | S01 周报数据绑定和局部刷新，S02 日期、类别、横条与表格联动，S03 离线 Mermaid、Markdown、代码、图片、折叠，S04 标签页状态和图例切换 | 官方完整目录互操作、旧文档自动迁移、更多图形、视觉基准、真实模型重复评测 |
| M2 | S05 问题回填和源码定位，S06 测试重跑，S07 取消与重试，S08 [表单与文件统计](workflow.md)，S09 在兼容宿主传递选择，S10 依赖图，S11 甘特图 | suite-code 完整会话联调、任务跨进程恢复、排期状态写回和多步骤表单 |
| M3 | [S12–S14 截图、性能和审批及 S21 轨迹](insights.md)，[S16 接口比较、S20 PDF 和 S22 模板](release.md)，[S17 选区编辑](edit.md)，[S20 表格导出](data-export.md)，MCP Apps 资源协商 | S15 事件流、S18 情景计算、S19 教学演示、真实宿主回归、跨组件选区和多表工作簿 |
| M4 | S23 单机只读快照链接，支持过期与撤销，[本机持久化批注、回复、建议决策](review.md) | 团队身份、跨机器共享、批注迁移、多人合并、连接器与应用沙箱 |

## 运行

建议在 Node.js 22 或 24 构建。浏览器测试默认使用已安装的 Chrome，可用 CANVAS_BROWSER=msedge 切换。构建会重建 dist。

```powershell
npm ci
npm run typecheck
npm test
npm run test:browser
node dist/cli.js create examples/architecture.json --open
$report = node dist/cli.js start examples/a2canvas.json | ConvertFrom-Json
$report.id
node dist/cli.js live $report.id --preview
```

打开输出的第一个地址可实时查看。第二个地址是启动时的只读快照，默认 15 分钟后失效。两个地址只监听 127.0.0.1。关闭进程终止访问，已下载的副本无法收回。第一个地址含临时凭证，不要分享或记录到公共日志。直接打开磁盘 HTML 不启动服务。

另开终端，进入同一仓库并使用相同的 CANVAS_DIR。以下示例从刚创建的修订 1 开始。第一次提交后可用相同输入重试。修改消息时须使用新 requestId 和当前 baseRevision。

```powershell
New-Item -ItemType Directory -Force -Path out | Out-Null
$id = 'cv_替换为实际编号'
@{
  id = $id
  baseRevision = 1
  requestId = 'build-2'
  messages = @(
    @{ version='1.0'; updateDataModel=@{ surfaceId='build'; path='/summary'; value='42 次失败' } }
    @{ version='1.0'; updateDataModel=@{ surfaceId='build'; path='/rows/0/1'; value=28 } }
  )
} | ConvertTo-Json -Depth 10 | Set-Content out/apply.json -Encoding utf8
node dist/cli.js apply out/apply.json
node dist/cli.js history $id
@{ id=$id; baseRevision=2; revision=1 } | ConvertTo-Json | Set-Content out/restore.json -Encoding utf8
node dist/cli.js restore out/restore.json
```

## 接入约定

- [完整工具表](../README.md#工具) 包含 17 个工具。CLI 的 `capabilities` 返回 A2UI 支持范围。每张画布最多一个活动 Surface，支持 v1.0 创建、组件更新、数据更新和删除。基础目录支持 Text、Column、Row、List、Card、Divider、Tabs 的部分属性。扩展目录 `urn:a2canvas:catalog:1` 用 Block 嵌入报告块。字段见 [Skill](../skills/canvas/SKILL.md)。
- 数据路径使用 JSON Pointer，根路径为 /，null 删除值。批次上限 100 条，最多 500 个组件，引用深度最多 24，消息批次和活动界面分别限制 2 MB。未到的组件或路径显示占位符。不支持的消息或目录会报错。数据修改通过校验后才提交。
- 服务端持久化整份快照。实时页面通常每秒检查版本，任务运行期间每 250 毫秒检查一次，有变化才下载渲染快照，按组件 ID 更新 DOM。独立 HTML 只含渲染数据。历史存储目录为同级的 cv_*.json.history。历史和请求记录暂不自动清理。异常断电可能留下锁文件，确认没有写进程后再处理。JSON 与 HTML 分别以临时文件替换，未提供跨文件的崩溃事务保证。
- 本地集成可调用 `serveCanvas(id, onSelect, directory)`。回调收到 id、revision、component、selected，通过宿主获取建议并调用 canvas_apply 更新对应问题的 suggestion。CLI live 只把事件输出到终端。回调与应用代码负责验证当前权限，选择事件不触发文件写入。调用 session.preview(ttlMs) 可取得只读链接，调用返回对象的 revoke() 可撤销，session.close() 关闭会话。
- MCP 客户端声明 io.modelcontextprotocol/ui 并支持 text/html;profile=mcp-app 时，服务返回 UI 资源和工具结果快照。支持 updateModelContext 时，用户可以把选择加入对话上下文。普通客户端仍使用文件路径。测试使用模拟父窗口和真实浏览器运行 SDK，未验证真实客户端的大小限制、沙箱策略及其扩展兼容性。
- 所有可调用本地 MCP 工具的进程共享 CANVAS_DIR 权限。实时预览的随机链接只保护该会话入口。仅在可信本机运行。离线报告包含可见数据及被筛选掉的记录，导出前需确认范围。

## 验证入口

[协议与存储测试](../test/canvas.test.ts) 覆盖旧工具、MCP 资源、宿主注册、非法批次、重试、并发、恢复和绑定。[浏览器测试](../test/live.test.ts) 覆盖 390 像素宽度、排序和焦点保留、选择与回填、撤销、离线图表、Markdown 和模拟 MCP Apps 握手。
