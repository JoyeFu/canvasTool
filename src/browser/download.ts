import { csvText, excelData, projectTable, type Dataset } from "../core/dataset"

declare global {
  interface Window {
    tableDownload: typeof tableDownload
  }
}
function tableDownload(getData: () => { table: Dataset; filtered: Dataset["rows"]; page: Dataset["rows"] }) {
  const dialog = document.createElement("dialog")
  dialog.className = "export-dialog"
  dialog.innerHTML = `<h2>导出表格</h2>
    <div class="controls"><label>范围 <select aria-label="导出范围"><option value="filtered">全部筛选结果</option><option value="page">当前页</option><option value="all">全部记录</option></select></label>
    <label>格式 <select aria-label="导出格式"><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option></select></label></div>
    <fieldset><legend>选择导出列</legend></fieldset>
    <p role="status"></p><div class="matrix"><table></table></div>
    <div class="controls"><button>取消</button><button>确认下载</button></div>`
  const [scope, format] = dialog.querySelectorAll("select")
  const [cancel, save] = dialog.querySelectorAll("button")
  const fields = dialog.querySelector("fieldset")!
  const preview = dialog.querySelector("table")!
  const status = dialog.querySelector("p")!
  const trigger = document.createElement("button")
  trigger.textContent = "导出数据"
  let snapshot: ReturnType<typeof getData>
  let checks: HTMLInputElement[] = []
  function selected(limit?: number) {
    const rows =
      scope.value === "all" ? snapshot.table.rows : scope.value === "page" ? snapshot.page : snapshot.filtered
    const data = projectTable(
      { ...snapshot.table, rows: limit ? rows.slice(0, limit) : rows },
      checks.flatMap((c, i) => (c.checked ? [i] : [])),
    )
    return { data, count: rows.length }
  }
  function draw() {
    preview.replaceChildren()
    save.disabled = !checks.some((c) => c.checked)
    if (save.disabled) {
      status.textContent = "请至少选择一列"
      return
    }
    const { data, count } = selected(5)
    status.textContent = count + " 行 · " + data.columns.length + " 列 · 预览前 " + Math.min(count, 5) + " 行"
    for (const [i, row] of [data.columns, ...data.rows].entries()) {
      const tr = preview.insertRow()
      for (const value of row) {
        const cell = document.createElement(i === 0 ? "th" : "td")
        cell.textContent = String(value)
        tr.append(cell)
      }
    }
  }
  dialog.onchange = draw
  trigger.onclick = () => {
    snapshot = getData()
    scope.value = "filtered"
    fields.querySelectorAll("label").forEach((label) => label.remove())
    checks = snapshot.table.columns.map((name) => {
      const checkbox = document.createElement("input")
      checkbox.type = "checkbox"
      if (snapshot.table.exportColumns && !snapshot.table.exportColumns.includes(name)) return checkbox
      checkbox.checked = true
      const label = document.createElement("label")
      label.append(checkbox, " ", name)
      fields.append(label)
      return checkbox
    })
    trigger.after(dialog)
    dialog.showModal()
    draw()
  }
  cancel.onclick = () => dialog.close()
  dialog.onclose = () => {
    dialog.remove()
    trigger.focus()
  }
  save.onclick = async () => {
    save.disabled = true
    try {
      const { data } = selected()
      const xlsx = format.value === "xlsx"
      const blob = new Blob([xlsx ? await excelData(data) : csvText(data)], {
        type: xlsx ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv;charset=utf-8",
      })
      if (!dialog.open) return
      const link = document.createElement("a")
      link.href = URL.createObjectURL(blob)
      link.download = xlsx ? "canvas.xlsx" : "canvas.csv"
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      dialog.close()
    } catch (error) {
      status.textContent = String(error)
    } finally {
      save.disabled = false
    }
  }
  return {
    trigger,
    close: () => {
      if (dialog.open) dialog.close()
    },
  }
}
window.tableDownload = tableDownload
