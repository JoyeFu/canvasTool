import type { Part, UI, Child, Click } from "./types"
export const planning = ({ el, table, printing }: Pick<UI, "el" | "table" | "printing">) => {
  const panel = (title: string, ...items: Child[]) =>
    el("section", { class: "panel column planning" }, [el("h2", {}, title), ...items])
  const button = (text: string, onclick: Click) => el("button", { type: "button", onclick }, text)
  const muted = (text: string) => el("span", { class: "muted" }, text)
  const controls = (...items: Child[]) => el("div", { class: "controls" }, items)
  const type = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v)
  const branch = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object"
  const pointer = (k: string) => k.replaceAll("~", "~0").replaceAll("/", "~1")
  function jsonTree(b: Omit<Part<"jsonTree">, "type">) {
    const root = JSON.parse(b.json)
    const query = el("input", { type: "search", "aria-label": "检索 " + b.title, placeholder: "搜索字段或值" })
    const area = el("div", { class: "json-tree" })
    const status = muted("")
    function draw(expanded = false) {
      const q = query.value.trim().toLowerCase()
      let matches = 0
      function render(v: unknown, key: string, path: string, level: number, all = false): HTMLElement | null {
        const nested = branch(v) && !(printing && Array.isArray(v) && v.length <= 6 && v.every((x) => !branch(x)))
        const value = nested ? type(v) + " · " + Object.keys(v).length : JSON.stringify(v)
        const match = q && (key.toLowerCase().includes(q) || (!nested && value.toLowerCase().includes(q)))
        if (match) matches++
        const children = nested
          ? Object.entries(v)
              .map(([k, child]) => render(child, k, path + "/" + pointer(k), level + 1, all || !!match))
              .filter(Boolean)
          : []
        if (q && !match && !all && !children.length) return null
        const heading = el(nested ? "summary" : "div", { title: path || "/" }, [
          el("b", {}, key + "  "),
          el("span", { class: "json-" + type(v) }, value),
        ])
        if (!nested) return heading
        const details = el("details", {}, [heading, el("div", { class: "json-indent" }, children)])
        details.open = printing || expanded || !!q || level === 0
        return details
      }
      area.replaceChildren(render(root, "$", "", 0) || muted("没有匹配字段"))
      status.textContent = q ? matches + " 处匹配" : ""
    }
    query.oninput = () => draw()
    draw()
    return el("div", { class: "column" }, [
      el("strong", {}, b.title),
      controls(
        query,
        button("全部展开", () => draw(true)),
        button("收起子项", () => {
          query.value = ""
          draw()
        }),
        status,
      ),
      area,
    ])
  }
  function compare(a: unknown, b: unknown) {
    const rows: string[][] = []
    const preview = (v: unknown) =>
      v === undefined ? "—" : branch(v) ? type(v) + " · " + Object.keys(v).length : JSON.stringify(v)
    function walk(old: unknown, next: unknown, path: string) {
      if (old === next) return
      if (type(old) === type(next) && branch(old) && branch(next)) {
        for (const k of new Set([...Object.keys(old), ...Object.keys(next)]))
          walk(
            Object.hasOwn(old, k) ? old[k] : undefined,
            Object.hasOwn(next, k) ? next[k] : undefined,
            path + "/" + pointer(k),
          )
        return
      }
      const kind =
        old === undefined ? "新增" : next === undefined ? "移除" : type(old) !== type(next) ? "类型变化" : "值变化"
      rows.push([kind, path || "/", preview(old), preview(next)])
    }
    walk(a, b, "")
    return rows
  }
  function api(b: Part<"api">) {
    const heading = el("div", { class: "api-header" }, [
      el("strong", {}, b.method),
      el("code", {}, b.path),
      el("b", { class: b.status < 400 ? "case-passed" : "case-failed" }, String(b.status)),
    ])
    const body = []
    if (b.previous !== undefined) {
      const diff = compare(JSON.parse(b.previous), JSON.parse(b.response))
      body.push(
        diff.length
          ? table({
              title: "响应差异 · " + diff.length + " 处",
              columns: ["变化", "JSON 路径", "原值", "当前值"],
              rows: diff,
            })
          : muted("与上一版响应一致"),
      )
    }
    if (b.request !== undefined) body.push(jsonTree({ title: "请求体", json: b.request }))
    body.push(jsonTree({ title: "响应体", json: b.response }))
    return panel(b.title, heading, ...body)
  }
  function heatmap(b: Part<"heatmap">) {
    const values = b.values.flat().filter((v) => v !== null)
    const min = Math.min(...values),
      max = Math.max(...values)
    const suffix = b.unit ? " " + b.unit : ""
    const status = el(
      "span",
      { role: "status", class: "muted" },
      values.length ? "范围 " + min + " – " + max + suffix + " · 颜色越深数值越大" : "暂无数据",
    )
    const grid = el("table", { class: "heat-grid" }, [
      el("thead", {}, el("tr", {}, [el("th", {}, ""), ...b.columns.map((c) => el("th", { scope: "col" }, c))])),
      el(
        "tbody",
        {},
        b.rows.map((r, y) =>
          el("tr", {}, [
            el("th", { scope: "row" }, r),
            ...b.values[y].map((v, x) => {
              if (v === null) return el("td", { class: "muted" }, "—")
              const description = r + " / " + b.columns[x] + " · " + v + suffix
              const cell = button(String(v), () => {
                status.textContent = description
              })
              cell.title = description
              cell.setAttribute("aria-label", description)
              const scale = min === max ? 0.5 : (v - min) / (max - min)
              cell.style.setProperty("--shade", 9 + scale * 60 + "%")
              cell.style.background = "color-mix(in srgb, var(--info) " + (9 + scale * 83) + "%, var(--surface))"
              if (scale > 0.65) cell.style.color = "white"
              return el("td", {}, cell)
            }),
          ]),
        ),
      ),
    ])
    return panel(b.title, status, el("div", { class: "matrix" }, grid))
  }
  function gantt(b: Part<"gantt">) {
    const at = (d: string) => Date.parse(d) / 86400000
    const start = Math.min(...b.tasks.map((t) => at(t.start))),
      end = Math.max(...b.tasks.map((t) => at(t.end)))
    const span = end - start + 1
    const date = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
    const tasks = new Map(b.tasks.map((t) => [t.id, t]))
    const details = el("div", { class: "callout", tone: "info" })
    const list = el("div", { class: "schedule" })
    const nodes = new Map()
    function select(t: Part<"gantt">["tasks"][number]) {
      const deps = t.dependsOn || []
      const following = b.tasks.filter((x) => x.dependsOn?.includes(t.id))
      for (const [id, node] of nodes) {
        node.setAttribute("aria-pressed", String(id === t.id))
        node.classList.toggle("predecessor", deps.includes(id))
      }
      const links = (name: string, items: typeof b.tasks) =>
        el("div", {}, [name + "  ", ...(items.length ? items.map((x) => button(x.label, () => select(x))) : ["无"])])
      details.replaceChildren(
        el("b", {}, t.label + " · " + t.progress + "%"),
        muted(t.start + " 至 " + t.end + " · " + (t.owner || "未分配")),
        links(
          "前置任务",
          deps.map((id) => tasks.get(id)!),
        ),
        links("后续任务", following),
      )
    }
    list.append(el("div", { class: "schedule-axis" }, [date(start), el("span", {}, date(end))]))
    for (const t of b.tasks) {
      const bar = el("span", { class: "schedule-bar" }, el("i"))
      bar.style.left = ((at(t.start) - start) / span) * 100 + "%"
      bar.style.width = ((at(t.end) - at(t.start) + 1) / span) * 100 + "%"
      bar.querySelector("i")!.style.width = t.progress + "%"
      const item = el("button", { class: "schedule-item", type: "button", onclick: () => select(t) }, [
        el("span", {}, [
          el("b", {}, t.label),
          muted((t.owner ? t.owner + " · " : "") + t.start.slice(5) + " – " + t.end.slice(5)),
        ]),
        el("span", { class: "schedule-track" }, bar),
        el("span", {}, t.progress + "%"),
      ])
      if (printing && t.dependsOn?.length)
        item.firstElementChild!.append(muted("前置 · " + t.dependsOn.map((id) => tasks.get(id)!.label).join("、")))
      item.title = t.start + " — " + t.end
      nodes.set(t.id, item)
      list.append(item)
    }
    if (!printing) select(b.tasks[0])
    return panel(b.title, list, details)
  }
  return { api, jsonTree, heatmap, gantt }
}

window.planning = planning
