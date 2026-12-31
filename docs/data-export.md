# 从回归报告导出表格

使用 [示例](../examples/export.json) 创建画布。原表有 6 行、5 列，搜索“支付”后点击“导出数据”。默认范围应显示 2 行、4 列，预览最多显示 5 行。可改成当前页或全部数据，取消不需要的列，再下载 Excel 或 CSV。页面搜索作用于原表，包括不导出的列。

## Agent 和 CLI

在仓库根目录运行 npm run build，再用 PowerShell 执行以下命令。工具名为 canvas_export_data，参数与下面的 JSON 一致。

```powershell
$report = node dist/cli.js create examples/export.json | ConvertFrom-Json
node dist/cli.js data $report.id
$request = @{ id=$report.id; table=1; columns=@("模块","失败"); search="支付" }
$file = Join-Path $env:TEMP "canvas-preview-$($report.id).json"
$request | ConvertTo-Json | Set-Content -Encoding utf8 $file
$preview = node dist/cli.js data $file | ConvertFrom-Json
$preview | ConvertTo-Json -Depth 5
```

核对行数和样例后，沿用查询条件和预览返回的修订号。

```powershell
$request.revision = $preview.revision
$request.format = "xlsx"
$request | ConvertTo-Json | Set-Content -Encoding utf8 $file
node dist/cli.js data $file
```

- 省略 table 可查看表格目录。编号从 1 开始，按文档顺序遍历显式 table，包括标签页和网格内的表格。图表或接口对比组件内部生成的表格不在目录内。
- columns 指定列名与顺序。search 在所选列内匹配，不区分大小写。工具读取保存版本，浏览器临时排序和翻页不会同步给工具。
- format 默认 preview。xlsx 保留数字类型、冻结表头并启用筛选。csv 使用带 BOM 的 UTF-8，对可能被识别为公式的文本添加单引号。html 生成只包含表题与选定数据的离线表格。
- 正式导出须提供当前 revision。版本冲突时请重新预览。输出写入新文件，返回 filePath、url 和 bytes。

## 分享前检查

在 table 上设置 exportColumns 可限定允许导出的列，省略时允许全部列。列名必须唯一且存在。该限制也适用于 canvas_export_pdf 中的显式表格。

**原画布 HTML、历史修订和源文件仍包含原始字段。** 即使限制了列，标题、其他组件、截图和保留列中仍可能出现相同信息。创建前移除敏感数据，分享时核对导出的文件。
