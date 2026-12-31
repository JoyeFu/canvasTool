import type { Component, Block, Part, Form, Task, Review, Table, El, Svg, HostSelection, EventData } from "./types"
type Chart = Omit<Part<"chart">, "type">
;(() => {
  const printing = window.__canvasPrint === true
  const pending: Promise<void>[] = []
  const data = JSON.parse(document.getElementById("data")!.textContent!)
  const number = (value: number | string) =>
    typeof value === "number" ? value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : value
  const el: El = (tag, props = {}, children = []) => {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(props)) {
      if (key === "class") node.className = String(value)
      else if (key === "tone") node.style.setProperty("--tone", `var(--${value || "neutral"})`)
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value as EventListener)
      else node.setAttribute(key, String(value))
    }
    node.append(
      ...[children]
        .flat()
        .filter((child) => child !== undefined && child !== null && child !== false)
        .map((c) => (c instanceof Node ? c : String(c))),
    )
    return node
  }
  const svg: Svg = (tag, attrs = {}, children = []) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag)
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
    node.append(...[children].flat())
    return node
  }
  const inline = (value: unknown) =>
    String(value)
      .split(/(`[^`]+`|\*\*[^*]+\*\*)/)
      .filter(Boolean)
      .map((part) =>
        part.startsWith("`") && part.endsWith("`") && part.length > 2
          ? el("code", {}, part.slice(1, -1))
          : part.startsWith("**") && part.endsWith("**") && part.length > 4
            ? el("strong", {}, part.slice(2, -2))
            : part,
      )
  const column = (blocks: Block[]): HTMLElement => el("div", { class: "column" }, blocks.map(render))

  function table(block: Table) {
    let sort = { index: -1, dir: 1 }
    const body = el("tbody")
    let page = 0
    const search = el("input", { type: "search", placeholder: "搜索当前表格", "aria-label": "搜索当前表格" })
    const field = el("select", { "aria-label": "筛选列" }, [
      el("option", { value: -1 }, "全部列"),
      ...block.columns.map((name, i) => el("option", { value: i }, name)),
    ])
    const reset = () => {
      page = 0
      draw()
    }
    search.oninput = field.onchange = reset
    const count = el("span", { class: "muted", role: "status" })
    const prev = el(
      "button",
      {
        onclick: () => {
          page--
          draw()
        },
      },
      "上一页",
    )
    const next = el(
      "button",
      {
        onclick: () => {
          page++
          draw()
        },
      },
      "下一页",
    )
    const limit = printing ? Number.MAX_SAFE_INTEGER : 25
    let filtered: Table["rows"] = []
    const download = printing
      ? null
      : window.tableDownload(() => ({
          table: block,
          filtered,
          page: filtered.slice(page * limit, (page + 1) * limit),
        }))
    const numeric = () =>
      block.columns.map(
        (_, index) => block.rows.length > 0 && block.rows.every((row) => typeof row[index] === "number"),
      )
    const buttons = block.columns.map((name, index) =>
      el(
        "button",
        {
          type: "button",
          title: "Sort",
          onclick: () => {
            sort =
              sort.index === index ? (sort.dir === 1 ? { index, dir: -1 } : { index: -1, dir: 1 }) : { index, dir: 1 }
            draw()
          },
        },
        name,
      ),
    )
    function draw() {
      const numbers = numeric()
      const q = search.value.toLowerCase()
      const rows = block.rows.filter(
        (row) =>
          !q ||
          row.some((cell, i) => (field.value === "-1" || +field.value === i) && String(cell).toLowerCase().includes(q)),
      )
      if (sort.index !== -1)
        rows.sort((a, b) => {
          const left = a[sort.index],
            right = b[sort.index]
          return (
            sort.dir * (numbers[sort.index] ? Number(left) - Number(right) : String(left).localeCompare(String(right)))
          )
        })
      buttons.forEach((button, index) => {
        button.textContent = block.columns[index] + (sort.index === index ? (sort.dir === 1 ? " ↑" : " ↓") : "")
      })
      filtered = rows
      page = Math.min(page, Math.max(0, Math.ceil(rows.length / limit) - 1))
      prev.disabled = !page
      next.disabled = (page + 1) * limit >= rows.length
      prev.hidden = next.hidden = rows.length <= limit
      count.textContent = rows.length ? rows.length + " 条 · 第 " + (page + 1) + " 页" : "没有匹配的记录"
      body.replaceChildren(
        ...rows.slice(page * limit, (page + 1) * limit).map((row) =>
          el(
            "tr",
            {},
            row.map((cell, index) =>
              el("td", numbers[index] ? { class: "num" } : {}, numbers[index] ? number(cell) : inline(cell)),
            ),
          ),
        ),
      )
    }
    draw()
    const alignment = numeric()
    const node = el("section", { class: "panel" }, [
      block.title && el("h3", {}, block.title),
      el("div", { class: "controls" }, [search, field, prev, next, count, download?.trigger]),
      el(
        "div",
        { class: "scroll" },
        el("table", {}, [
          el(
            "thead",
            {},
            el(
              "tr",
              {},
              buttons.map((button, index) => el("th", alignment[index] ? { class: "num" } : {}, button)),
            ),
          ),
          body,
        ]),
      ),
    ])
    const update = (value: Table) => {
      download?.close()
      block = value
      const align = numeric()
      buttons.forEach((button, i) => button.parentElement!.classList.toggle("num", align[i]))
      const title = node.querySelector("h3")
      if (title) title.textContent = block.title || ""
      else if (block.title) node.prepend(el("h3", {}, block.title))
      draw()
    }
    return Object.assign(node, { update })
  }

  function chart(block: Chart) {
    const host = el("div", { class: "chart" })
    let drawn = 0
    const hidden = new Set()
    function repaint() {
      const series = block.series.map((series, index) => ({ ...series, index })).filter((_, i) => !hidden.has(i))
      if (drawn) host.replaceChildren(...plot({ ...block, series }, host, drawn))
    }
    // Redrawn at the host's width so axis labels keep one size in narrow and wide panels.
    new ResizeObserver(() => {
      const width = Math.round(host.clientWidth)
      if (width === 0 || width === drawn) return
      drawn = width
      repaint()
    }).observe(host)
    return el("section", { class: "panel" }, [
      el("h3", {}, block.unit ? `${block.title} (${block.unit})` : block.title),
      block.series.length > 1 &&
        el(
          "div",
          { class: "legend" },
          block.series.map((series, s) => {
            const swatch = el("i")
            swatch.style.background = color(s)
            const button = el(
              "button",
              {
                type: "button",
                "aria-pressed": "true",
                onclick: () => {
                  if (hidden.has(s)) hidden.delete(s)
                  else if (hidden.size < block.series.length - 1) hidden.add(s)
                  button.setAttribute("aria-pressed", String(!hidden.has(s)))
                  button.style.opacity = hidden.has(s) ? ".45" : "1"
                  repaint()
                },
              },
              [swatch, series.name],
            )
            return button
          }),
        ),
      host,
    ])
  }

  const color = (index: number) => `var(--s${index % 6})`

  function plot(
    block: Omit<Chart, "series"> & { series: (Chart["series"][number] & { index: number })[] },
    host: HTMLElement,
    width: number,
  ) {
    const height = 220,
      left = 48,
      right = 12,
      top = 10,
      bottom = 26
    const positive = block.labels.map(() => 0),
      negative = block.labels.map(() => 0)
    let low = 0,
      high = 0
    const points = block.series.map((series) =>
      series.values.map((v, i) => {
        const sums = v >= 0 ? positive : negative
        const base = block.kind === "stacked" ? sums[i] : 0
        const end = base + v
        sums[i] = end
        low = Math.min(low, end)
        high = Math.max(high, end)
        return [base, end]
      }),
    )
    if (low === high) high = 1
    const magnitude = 10 ** Math.floor(Math.log10((high - low) / 4))
    const step = [1, 2, 2.5, 5, 10].map((n) => n * magnitude).find((n) => n * 5 >= high - low) || magnitude * 10
    const floor = Math.floor(low / step) * step,
      ceil = Math.ceil(high / step) * step
    const y = (value: number) => top + ((ceil - value) / (ceil - floor)) * (height - top - bottom)
    const band = (width - left - right) / Math.max(1, block.labels.length)
    const x = (index: number) => left + band * (index + 0.5)
    const ticks = Array.from({ length: Math.round((ceil - floor) / step) + 1 }, (_, index) => floor + index * step)
    const every = Math.ceil(block.labels.length / Math.max(2, Math.floor(width / 64)))
    const marks = ["line", "area", "scatter"].includes(block.kind)
      ? block.series.flatMap((series, s) => [
          ...(block.kind === "area"
            ? [
                svg("polygon", {
                  points: [
                    x(0) + "," + y(0),
                    ...series.values.map((v, i) => x(i) + "," + y(v)),
                    x(series.values.length - 1) + "," + y(0),
                  ].join(" "),
                  fill: color(series.index),
                  "fill-opacity": 0.14,
                }),
              ]
            : []),
          ...(block.kind === "scatter"
            ? []
            : [
                svg("polyline", {
                  points: series.values.map((v, i) => x(i) + "," + y(v)).join(" "),
                  fill: "none",
                  stroke: color(series.index),
                  "stroke-width": 2,
                }),
              ]),
          ...series.values.map((v, i) => svg("circle", { cx: x(i), cy: y(v), r: 2.5, fill: color(series.index) })),
        ])
      : block.series.flatMap((series, s) => {
          const stacked = block.kind === "stacked"
          const slot = (band * 0.72) / (stacked ? 1 : block.series.length)
          return points[s].map(([base, end], i) =>
            svg("rect", {
              x: x(i) - band * 0.36 + (stacked ? 0 : slot * s),
              y: Math.min(y(end), y(base)),
              width: Math.max(1, slot - 1),
              height: Math.abs(y(base) - y(end)),
              rx: stacked ? 0 : 1.5,
              fill: color(series.index),
            }),
          )
        })
    const tip = el("div", { class: "tip" })
    const unit = block.unit ? ` ${block.unit}` : ""
    const hits = block.labels.map((label, i) => {
      const hit = svg("rect", {
        x: left + band * i,
        y: top,
        width: band,
        height: height - top - bottom,
        fill: "transparent",
      })
      hit.addEventListener("pointermove", (event) => {
        const box = host.getBoundingClientRect()
        tip.replaceChildren(
          el("strong", {}, label),
          ...block.series.map((series) => el("div", {}, `${series.name}: ${number(series.values[i])}${unit}`)),
        )
        tip.style.display = "block"
        const at = event.clientX - box.left
        tip.style.left = `${Math.max(0, at + 12 + tip.offsetWidth > box.width ? at - tip.offsetWidth - 12 : at + 12)}px`
        tip.style.top = `${Math.max(0, event.clientY - box.top - 20)}px`
        hit.setAttribute("fill", "color-mix(in srgb, var(--text) 5%, transparent)")
      })
      hit.addEventListener("pointerleave", () => {
        tip.style.display = "none"
        hit.setAttribute("fill", "transparent")
      })
      return hit
    })
    return [
      svg("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": block.title }, [
        ...ticks.map((t) =>
          svg("g", {}, [
            svg("line", { x1: left, x2: width - right, y1: y(t), y2: y(t), stroke: "var(--line)" }),
            svg("text", { x: left - 6, y: y(t) + 4, "text-anchor": "end" }, number(t)),
          ]),
        ),
        ...block.labels.flatMap((label, i) =>
          i % every ? [] : [svg("text", { x: x(i), y: height - 8, "text-anchor": "middle" }, label)],
        ),
        ...marks,
        ...hits,
      ]),
      tip,
    ]
  }

  function tabs(block: Part<"tabs">) {
    if (printing)
      return el(
        "div",
        { class: "column" },
        block.tabs.map((tab) =>
          el("section", { class: "column print-tab" }, [el("h2", {}, tab.label), ...tab.blocks.map(render)]),
        ),
      )
    const panel = el("div", { class: "column", role: "tabpanel" })
    const panes = new Map()
    const buttons = block.tabs.map((tab, index) =>
      el("button", { type: "button", role: "tab", onclick: () => show(index) }, tab.label),
    )
    function show(index: number) {
      buttons.forEach((button, i) => button.setAttribute("aria-selected", String(i === index)))
      if (!panes.has(index)) panes.set(index, block.tabs[index].blocks.map(render))
      panel.replaceChildren(...panes.get(index))
    }
    show(0)
    return el("div", { class: "tabs" }, [el("div", { class: "tablist", role: "tablist" }, buttons), panel])
  }

  function dashboard(block: Part<"dashboard">) {
    const from = el("input", { type: "date", "aria-label": "开始日期" })
    const to = el("input", { type: "date", "aria-label": "结束日期" })
    const category = el("select", { "aria-label": "类别" })
    const summary = el("div", { role: "status" })
    const graph = el("div")
    const detail = table({ columns: ["日期", "类别", "数值"], rows: [] })
    const categories = () => [...new Set(block.records.map((r) => r.category))]
    function refresh() {
      const visible = block.records.filter(
        (r) => (!from.value || r.date >= from.value) && (!to.value || r.date <= to.value),
      )
      const groups = new Map()
      for (const r of visible) groups.set(r.category, (groups.get(r.category) || 0) + r.value)
      const rows = visible.filter((r) => !category.value || category.value === r.category)
      const total = rows.reduce((sum, r) => sum + r.value, 0)
      summary.textContent = rows.length
        ? rows.length + " 条记录 · 合计 " + number(total) + (block.unit || "")
        : "暂无符合条件的数据"
      const max = Math.max(1, ...Array.from(groups.values(), Math.abs))
      graph.replaceChildren(
        ...Array.from(groups, ([name, value]) => {
          const btn = el(
            "button",
            {
              class: "bar",
              "aria-pressed": String(name === category.value),
              onclick: () => {
                category.value = name === category.value ? "" : name
                refresh()
              },
            },
            [el("span", {}, name), el("b", {}, number(value))],
          )
          btn.style.setProperty("--amount", (Math.abs(value) / max) * 100 + "%")
          return btn
        }),
      )
      detail.update({ columns: ["日期", "类别", "数值"], rows: rows.map((r) => [r.date, r.category, r.value]) })
    }
    from.onchange = to.onchange = category.onchange = refresh
    const reset = el(
      "button",
      {
        onclick: () => {
          from.value = to.value = category.value = ""
          refresh()
        },
      },
      "重置",
    )
    const title = el("h2")
    const node = el("section", { class: "column" }, [
      title,
      el("div", { class: "controls" }, [from, to, category, reset]),
      summary,
      graph,
      detail,
    ])
    const update = (next: Part<"dashboard">) => {
      block = next
      title.textContent = block.title
      const active = category.value
      const names = categories()
      category.replaceChildren(
        el("option", { value: "" }, "全部类别"),
        ...names.map((n) => el("option", { value: n }, n)),
      )
      if (names.includes(active)) category.value = active
      refresh()
    }
    update(block)
    return Object.assign(node, { update })
  }

  function code(block: Part<"code" | "diff">) {
    const source = el("code", {}, block.text)
    const lang = block.type === "diff" ? "diff" : block.language
    if (lang && window.technical) {
      const html = window.technical.highlight(block.text, lang)
      if (html) source.innerHTML = html
    }
    const copy = el(
      "button",
      {
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(block.text)
            copy.textContent = "已复制"
          } catch {
            copy.textContent = "请手动复制"
          }
        },
      },
      "复制",
    )
    return el("details", { open: "" }, [el("summary", {}, lang || "代码"), copy, el("pre", {}, source)])
  }

  function render(block: Block): HTMLElement {
    switch (block.type) {
      case "heading":
        return el("h2", {}, block.text)
      case "text":
        return el("p", block.muted ? { class: "muted" } : {}, inline(block.text))
      case "callout":
        return el("div", { class: "callout", tone: block.tone || "info" }, [
          block.title && el("b", {}, block.title),
          el("p", {}, inline(block.text)),
        ])
      case "stats":
        return el(
          "div",
          { class: "stats" },
          block.items.map((item) =>
            el("div", { class: "stat", tone: item.tone }, [
              el("strong", {}, number(item.value)),
              el("span", {}, item.label),
            ]),
          ),
        )
      case "table":
        return table(block)
      case "chart":
        return chart(block)
      case "list":
        return el(
          block.ordered ? "ol" : "ul",
          {},
          block.items.map((item) => el("li", {}, inline(item))),
        )
      case "testReport":
        return engineering.testReport(block)
      case "dependencyGraph":
        return engineering.dependencyGraph(block)
      case "screenshots":
        return insights.screenshots(block)
      case "performance":
        return insights.performance(block)
      case "trace":
        return insights.trace(block)
      case "approval":
        return insights.approval(block)
      case "api":
        return planning.api(block)
      case "jsonTree":
        return planning.jsonTree(block)
      case "gantt":
        return planning.gantt(block)
      case "heatmap":
        return planning.heatmap(block)
      case "divider":
        return el("hr", { class: block.axis === "vertical" ? "vertical" : "" })
      case "dashboard":
        return dashboard(block)
      case "image":
        return el("img", { alt: block.alt, src: block.src })
      case "details":
        return el("details", {}, [el("summary", {}, block.title), el("p", {}, inline(block.text))])
      case "diff":
      case "code":
        return code(block)
      case "markdown": {
        const node = el("section", { class: "markdown" })
        node.innerHTML = window.technical.markdown(block.text)
        return node
      }
      case "mermaid": {
        const node = el("section", { class: "panel" }, "正在绘制…")
        pending.push(window.drawDiagram(node, block.text))
        return node
      }
      case "grid":
        return el("div", { class: "grid" }, block.columns.map(column))
      case "tabs":
        return tabs(block)
    }
  }

  let revision = Number(document.getElementById("data")!.dataset.revision)
  let hostSelection: HostSelection = null
  const status = el("span", { class: "source", role: "status" })
  type MountedNode = HTMLElement & { tabsKey?: string; panes?: HTMLElement[]; update?: (value: Component) => void }
  const mounted = new Map<string, { node: MountedNode; type: string; signature: string; columns?: string }>()
  const actions = document.getElementById("data")!.dataset.actions!.split(",")
  const editor = window.canvasEditor?.({ el, revision: () => revision })
  const enabled = (action: string) =>
    window.connectCanvas ? !!hostSelection && action === "submit" : actions.includes(action)
  async function dispatch(button: HTMLButtonElement, feedback: HTMLElement, event: EventData) {
    button.disabled = true
    try {
      if (hostSelection) {
        await hostSelection(event)
        feedback.textContent = "已添加到对话上下文"
        return true
      }
      const res = await fetch("action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(event),
      })
      feedback.textContent = res.ok
        ? "请求已送达宿主"
        : res.status === 409
          ? "版本过期或请求重复，请核对最新状态"
          : "宿主未接受请求"
      return res.ok
    } catch {
      feedback.textContent = "连接失败，请重试"
      return false
    } finally {
      button.disabled = false
    }
  }
  function formPanel(block: Form) {
    const fields = el("div", { class: "fields" })
    const feedback = el("span", { role: "status", class: "muted" })
    const preview = el("div", { class: "column" })
    const prepare = el("button", { type: "button" }, "预览参数")
    const clear = el("button", { type: "button" }, "清空")
    const controls = block.fields.map((f) => {
      const input =
        f.kind === "select"
          ? el("select", {}, [
              el("option", { value: "" }, "请选择"),
              ...f.options.map((v) => el("option", { value: v }, v)),
            ])
          : el("input", { type: f.kind })
      input.required = !!f.required
      input.disabled = !enabled("submit")
      input.setAttribute("aria-label", f.label)
      if (f.kind === "text" && input instanceof HTMLInputElement) input.maxLength = f.maxLength
      if (f.kind === "number" && input instanceof HTMLInputElement) {
        input.step = f.integer ? "1" : "any"
        if (f.min !== undefined) input.min = String(f.min)
        if (f.max !== undefined) input.max = String(f.max)
      }
      input.oninput = () => {
        preview.replaceChildren()
        feedback.textContent = ""
        input.setCustomValidity("")
      }
      fields.append(el("label", {}, [el("span", {}, f.label + (f.required ? " *" : "")), input]))
      return [f, input] as const
    })
    clear.onclick = () => {
      for (const [, input] of controls) {
        input.value = ""
        if ("checked" in input) input.checked = false
        input.dispatchEvent(new Event("input"))
      }
    }
    prepare.onclick = () => {
      const values: Record<string, unknown> = {}
      const lines = []
      for (const [f, input] of controls) {
        if (f.kind === "text" && f.required && !input.value.trim()) input.setCustomValidity("请填写" + f.label)
        if (!input.reportValidity()) {
          feedback.textContent = f.label + " · " + input.validationMessage
          return
        }
        const value = f.kind === "checkbox" && "checked" in input ? input.checked : input.value.trim()
        if (value === "") continue
        values[f.name] = f.kind === "number" ? Number(value) : value
        lines.push(el("li", {}, f.label + " · " + (typeof value === "boolean" ? (value ? "是" : "否") : value)))
      }
      const event = { component: block.id, revision, action: "submit", values }
      const confirm = el("button", { type: "button" }, hostSelection ? "添加到对话" : "确认提交")
      confirm.onclick = async () => {
        if (event.revision !== revision) {
          feedback.textContent = "画布已更新，请重新预览"
          preview.replaceChildren()
          return
        }
        if (await dispatch(confirm, feedback, event)) preview.replaceChildren()
      }
      preview.replaceChildren(el("ul", {}, lines), confirm)
    }
    return el("section", { class: "panel column" }, [
      el("h2", {}, block.title),
      fields,
      enabled("submit") ? el("div", { class: "controls" }, [prepare, clear]) : "只读 · 当前环境未连接表单处理程序",
      preview,
      feedback,
    ])
  }
  function taskPanel(block: Task) {
    const states = { queued: "排队中", running: "运行中", failed: "失败", cancelled: "已取消", completed: "已完成" }
    const action = ["queued", "running"].includes(block.state) ? "cancel" : "retry"
    const feedback = el("span", { role: "status" })
    const button = el("button", { type: "button" }, action === "cancel" ? "取消任务" : "重试任务")
    button.onclick = async () => {
      const event = { component: block.id, revision, action, runId: block.runId }
      if (await dispatch(button, feedback, event)) button.disabled = true
    }
    return el("section", { class: "panel column" }, [
      el("h2", {}, block.title),
      el("span", {}, states[block.state] + " · " + block.progress + "% · " + block.runId),
      el("progress", {
        value: block.progress,
        max: 100,
        "aria-label": block.title,
        ...(action === "cancel" ? { "data-active": "" } : {}),
      }),
      block.detail && el("p", { class: "muted" }, block.detail),
      block.state !== "completed" && enabled(action) && button,
      feedback,
    ])
  }

  function review(block: Review) {
    const items = el("div", { class: "column" })
    const feedback = el("span", { role: "status", class: "muted" })
    const submit = el("button", { type: "button" }, "提交选中问题")
    const selected = () => Array.from(items.querySelectorAll<HTMLInputElement>("input:checked"), (input) => input.value)
    const update = (next: Review) => {
      const checked = new Set(selected())
      items.replaceChildren(
        ...next.issues.map((item) => {
          const box = el("input", { type: "checkbox", value: item.id })
          box.checked = checked.has(item.id)
          box.disabled = window.connectCanvas ? !hostSelection : !revision
          return el("div", { class: "panel" }, [
            el("label", {}, [box, " ", el("b", {}, item.title)]),
            item.location &&
              (enabled("source")
                ? el(
                    "button",
                    {
                      type: "button",
                      onclick: (e) =>
                        dispatch(e.currentTarget, feedback, {
                          component: block.id,
                          revision,
                          action: "source",
                          issueId: item.id,
                        }),
                    },
                    item.location,
                  )
                : el("code", {}, item.location)),
            item.suggestion && el("pre", {}, item.suggestion),
          ])
        }),
      )
      feedback.textContent = ""
    }
    submit.onclick = async () => {
      const ids = selected()
      if (!ids.length) {
        feedback.textContent = "请先选择问题"
        return
      }
      submit.disabled = true
      try {
        if (hostSelection) {
          await hostSelection({ component: block.id, revision, selected: ids })
          feedback.textContent = "已添加到对话上下文"
          return
        }
        const res = await fetch("select", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ component: block.id, revision, selected: ids }),
        })
        feedback.textContent = res.ok ? "已提交 " + ids.length + " 项" : "版本过期或请求重复，请检查选择"
      } catch {
        feedback.textContent = "连接失败"
      } finally {
        submit.disabled = false
      }
    }
    update(block)
    const node = el("section", { class: "column" }, [
      items,
      (window.connectCanvas ? hostSelection : revision) ? submit : "离线快照 · 只读",
      feedback,
    ])
    return Object.assign(node, { update })
  }
  function sync(blocks: (Block | Component)[]) {
    const active = new Set<string>()
    const isComponent = (block: Block | Component): block is Component => !!block.id
    function mount(b: Block | Component): HTMLElement {
      if (!isComponent(b)) return render(b)
      active.add(b.id)
      const old = mounted.get(b.id)
      const container = b.type === "row" || b.type === "column" || b.type === "card"
      const columns = "columns" in b ? JSON.stringify(b.columns) : undefined
      const signature = container ? b.type : JSON.stringify(b)
      let node: HTMLElement
      if (b.type === "surfaceTabs") {
        const children = b.children
        const contents = children.map(mount)
        const key = JSON.stringify([b.labels, children.map((c) => c.id)])
        if (old?.type === b.type && old.node.tabsKey === key) {
          old.node.panes!.forEach((pane: HTMLElement, i: number) => reconcile(pane, [contents[i]]))
          return old.node
        }
        const activeId = old?.node.dataset.selected
        const initial = Math.max(
          0,
          children.findIndex((child) => child.id === activeId),
        )
        node = el("div", { class: "tabs" })
        const panes = contents.map((child, i) =>
          el(
            "section",
            { role: "tabpanel", class: "print-tab" },
            printing ? [el("h2", {}, b.labels[i]), child] : [child],
          ),
        )
        Object.assign(node, { panes, tabsKey: key })
        const buttons = b.labels.map((title: string, i: number) =>
          el("button", { role: "tab", onclick: () => choose(i) }, title),
        )
        function choose(index: number) {
          node.dataset.selected = children[index].id
          panes.forEach((pane, i) => {
            pane.hidden = !printing && i !== index
          })
          buttons.forEach((btn: HTMLButtonElement, i: number) => btn.setAttribute("aria-selected", String(index === i)))
        }
        node.append(el("div", { role: "tablist", class: "tablist" }, buttons), ...panes)
        choose(initial)
      } else if ("children" in b) {
        node =
          old?.signature === signature
            ? old.node
            : el("div", { class: b.type === "row" ? "grid" : b.type === "card" ? "panel column" : "column" })
        reconcile(node, b.children.map(mount))
      } else if (old?.signature === signature) return old.node
      else if (old?.node.update && old.type === b.type && columns === old.columns) {
        node = old.node
        old.node.update(b)
      } else if (b.type === "form") node = formPanel(b)
      else if (b.type === "task") node = taskPanel(b)
      else node = b.type === "review" ? review(b) : render(b)
      if (editor && "text" in b) node = editor.wrap({ id: b.id, type: b.type, text: b.text }, node)
      node.dataset.component = b.id
      mounted.set(b.id, { node, signature, type: b.type, columns })
      return node
    }
    function reconcile(parent: HTMLElement, children: HTMLElement[]) {
      const keep = new Set<Element>(children)
      for (const child of Array.from(parent.children)) if (!keep.has(child)) child.remove()
      children.forEach((child, i) => {
        if (child !== parent.children[i]) parent.insertBefore(child, parent.children[i] || null)
      })
      while (parent.children.length > children.length) parent.lastElementChild!.remove()
    }
    reconcile(content, blocks.map(mount))
    for (const id of mounted.keys()) if (!active.has(id)) mounted.delete(id)
  }
  const content = el("div", { class: "column" })
  async function poll() {
    try {
      const res = await fetch("state", { cache: "no-store", headers: { "If-None-Match": '"' + revision + '"' } })
      if (!res.ok && res.status !== 304) throw Error()
      editor?.count(Number(res.headers.get("X-Canvas-Pending")))
      const next = res.status === 304 ? { revision } : await res.json()
      if (next.revision > revision) {
        sync(next.canvas.blocks)
        document.querySelector("h1")!.textContent = document.title = next.canvas.title
        revision = next.revision
      }
      status.textContent = "本机实时预览 · v" + revision
    } catch {
      status.textContent = "连接中断 · 正在重试"
    }
    setTimeout(poll, content.querySelector("progress[data-active]") ? 250 : 1000)
  }

  document.title = data.title
  document
    .getElementById("root")!
    .append(
      el("header", {}, [
        el("h1", {}, data.title),
        data.description && el("p", { class: "muted" }, inline(data.description)),
        data.source && el("p", { class: "source" }, data.source),
      ]),
      ...(revision || window.connectCanvas ? [status] : []),
      ...(editor ? [editor.toolbar] : []),
      content,
    )
  const planning = window.planning?.({ el, table, printing })
  const insights = window.insights?.({ el, chart, table, enabled, dispatch, revision: () => revision, printing })
  const engineering = window.engineering?.({ el, svg, enabled, dispatch, revision: () => revision, printing })
  sync(data.blocks)
  if (printing) {
    for (const details of document.querySelectorAll("details")) details.open = true
    window.__canvasReady = Promise.all(pending)
  }
  if (revision) poll()
  if (window.connectCanvas)
    window.connectCanvas((next, select) => {
      hostSelection = select
      mounted.clear()
      revision = next.revision
      document.querySelector("h1")!.textContent = next.canvas.title
      status.textContent = [next.canvas.description, next.canvas.source, "v" + revision].filter(Boolean).join(" · ")
      sync(next.canvas.blocks)
    }, status)
})()
