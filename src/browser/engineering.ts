type GraphBlock = Part<"dependencyGraph">
type Edge = GraphBlock["edges"][number]
import type { Part, UI, Click } from "./types"
import { Graph, layout, graphlib } from "@dagrejs/dagre"

let diagramId = 0
export const engineering = ({ el, svg, enabled, dispatch, revision, printing }: Omit<UI, "table" | "chart">) => {
  const button = (text: string, onclick: Click) => el("button", { type: "button", onclick }, text)
  const option = (value: string, text: string) => el("option", { value }, text)
  const label = (text: string) => el("span", { class: "muted" }, text)
  const location = (b: { id?: string }, item: { id: string; location?: string }, status: HTMLElement) =>
    !item.location
      ? null
      : b.id && enabled("source")
        ? button(item.location, (e) =>
            dispatch(e.currentTarget, status, {
              component: b.id,
              revision: revision(),
              action: "source",
              issueId: item.id,
            }),
          )
        : el("code", {}, item.location)

  function dependencyGraph(b: Part<"dependencyGraph">) {
    const marker = "arrow" + ++diagramId
    const title = el("h2")
    const selector = el("select", { "aria-label": "定位模块" })
    const direction = el("select", { "aria-label": "依赖范围" }, [
      option("all", "全部依赖"),
      option("out", "依赖的模块"),
      option("in", "引用方"),
      option("cycles", "循环依赖"),
    ])
    const summary = label("")
    const viewport = el("div", { class: "map-viewport", tabindex: "0", "aria-label": "依赖图，可拖动查看" })
    const detail = el("div", { class: "map-detail" })
    const status = el("span", { role: "status" })
    let current: string,
      zoom = 1,
      graph: Graph,
      byId: Map<string, GraphBlock["nodes"][number]>,
      aliases: Map<string, string>,
      cycles: Map<string, number>,
      cyclicEdges: (e: Edge) => boolean
    function select(id: string) {
      current = id
      selector.value = id
      if (direction.value === "cycles" && !cycles.has(id)) direction.value = "all"
      draw(true)
    }
    function draw(center: boolean) {
      const active = byId.get(current)!
      const filter = direction.value
      const edges = b.edges.filter(
        (e) =>
          filter === "all" ||
          (filter === "out" && e.from === current) ||
          (filter === "in" && e.to === current) ||
          (filter === "cycles" && cyclicEdges(e)),
      )
      const ids = new Set(edges.flatMap((e) => [e.from, e.to]))
      if (filter === "all") for (const n of b.nodes) ids.add(n.id)
      if (filter !== "cycles") ids.add(current)
      summary.textContent = ids.size + " 个模块 · " + edges.length + " 条依赖 · " + cycles.size + " 个模块参与循环"
      const incoming = b.edges.filter((e) => e.to === current)
      const outgoing = b.edges.filter((e) => e.from === current)
      function neighbors(name: string, list: Edge[], key: "from" | "to") {
        return el("div", {}, [
          el("b", {}, name + " · " + list.length),
          ...list.map((e) =>
            el("div", { class: "neighbor" }, [
              button(byId.get(e[key])!.label, () => select(e[key])),
              e.evidence && label(e.evidence),
            ]),
          ),
        ])
      }
      detail.replaceChildren(
        el("div", {}, [
          el("strong", {}, active.label),
          location(b, active, status),
          active.detail && el("p", {}, active.detail),
        ]),
        neighbors("依赖的模块", outgoing, "to"),
        neighbors("引用方", incoming, "from"),
      )
      if (!ids.size) {
        viewport.replaceChildren(label("未发现循环依赖"))
        return
      }
      const g = new Graph().setGraph({ rankdir: "LR", nodesep: 18, ranksep: 52, marginx: 16, marginy: 16 })
      for (const id of ids) g.setNode(aliases.get(id)!, { width: 156, height: 46 })
      for (const e of edges) g.setEdge(aliases.get(e.from)!, aliases.get(e.to)!, {})
      layout(g)
      const { width, height } = g.graph()
      const canvas = svg(
        "svg",
        { viewBox: [0, 0, width, height].join(" "), width: width * zoom, height: height * zoom },
        [
          svg(
            "defs",
            {},
            svg(
              "marker",
              { id: marker, viewBox: "0 0 10 10", refX: 10, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto" },
              svg("path", { d: "M0 0L10 5L0 10Z", fill: "var(--muted)" }),
            ),
          ),
        ],
      )
      for (const e of edges) {
        const points = g
          .edge(aliases.get(e.from)!, aliases.get(e.to)!)
          .points.map((p: { x: number; y: number }) => p.x + "," + p.y)
          .join(" ")
        canvas.append(
          svg(
            "polyline",
            {
              points,
              fill: "none",
              "marker-end": "url(#" + marker + ")",
              stroke: cyclicEdges(e)
                ? "var(--danger)"
                : e.from === current || e.to === current
                  ? "var(--info)"
                  : "var(--faint)",
              "stroke-width": 1.6,
            },
            svg("title", {}, e.evidence || e.from + " → " + e.to),
          ),
        )
      }
      for (const id of ids) {
        const n = byId.get(id)!,
          point = g.node(aliases.get(id)!)
        const line = n.label.length > 19 ? n.label.slice(0, 17) + "…" : n.label
        const node = svg(
          "g",
          {
            transform: "translate(" + point.x + " " + point.y + ")",
            role: "button",
            tabindex: 0,
            "aria-label": n.label,
            "aria-pressed": String(current === id),
          },
          [
            svg("title", {}, n.label),
            svg("rect", {
              x: -78,
              y: -23,
              width: 156,
              height: 46,
              rx: 8,
              stroke: cycles.has(id) ? "var(--danger)" : "var(--line)",
              fill: current === id ? "var(--info)" : "var(--surface)",
            }),
            svg(
              "text",
              { "text-anchor": "middle", y: 4, "font-size": 12, fill: current === id ? "#fff" : "var(--text)" },
              line,
            ),
          ],
        )
        node.onclick = () => select(id)
        node.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            select(id)
            selector.focus()
          }
        }
        canvas.append(node)
      }
      viewport.replaceChildren(canvas)
      if (center && ids.has(current)) {
        const p = g.node(aliases.get(current)!)
        viewport.scrollLeft = p.x * zoom - viewport.clientWidth / 2
        viewport.scrollTop = p.y * zoom - viewport.clientHeight / 2
      }
    }
    let drag: [number, number] | undefined
    viewport.onpointerdown = (e) => {
      if (e.pointerType !== "mouse" || (e.target instanceof Element && e.target.closest("g"))) return
      drag = [e.clientX + viewport.scrollLeft, e.clientY + viewport.scrollTop]
      viewport.setPointerCapture(e.pointerId)
    }
    viewport.onpointermove = (e) => {
      if (!drag) return
      viewport.scrollLeft = drag[0] - e.clientX
      viewport.scrollTop = drag[1] - e.clientY
    }
    viewport.onlostpointercapture = () => {
      drag = undefined
    }
    selector.onchange = () => select(selector.value)
    direction.onchange = () => {
      if (direction.value === "cycles" && cycles.size && !cycles.has(current)) select(cycles.keys().next().value!)
      else draw(true)
    }
    function fit() {
      const canvas = viewport.querySelector("svg")
      if (!canvas) return
      const { width, height } = canvas.viewBox.baseVal
      zoom = Math.min(1, viewport.clientWidth / width, viewport.clientHeight / height)
      draw(false)
    }
    function scale(value: number) {
      zoom = Math.max(0.45, Math.min(2, value))
      draw(true)
    }
    const host = el("section", { class: "panel column" }, [
      title,
      el("div", { class: "controls" }, [
        selector,
        direction,
        button("缩小", () => scale(zoom / 1.2)),
        button("放大", () => scale(zoom * 1.2)),
        button("适应窗口", fit),
        button("重置", () => {
          direction.value = "all"
          scale(1)
        }),
      ]),
      summary,
      viewport,
      detail,
      status,
    ])
    const update = (next: GraphBlock) => {
      b = next
      title.textContent = b.title
      byId = new Map(b.nodes.map((n) => [n.id, n]))
      aliases = new Map(b.nodes.map((n, i) => [n.id, "node" + i]))
      graph = new Graph()
      for (const id of aliases.values()) graph.setNode(id)
      for (const e of b.edges) graph.setEdge(aliases.get(e.from)!, aliases.get(e.to)!)
      cycles = new Map()
      graphlib.alg.findCycles(graph).forEach((group, i) => {
        for (const id of group) cycles.set(b.nodes[Number(id.slice(4))].id, i)
      })
      cyclicEdges = (e) => cycles.has(e.from) && cycles.get(e.from) === cycles.get(e.to)
      selector.replaceChildren(...b.nodes.map((n) => option(n.id, n.label)))
      select(byId.has(current) ? current : b.nodes[0].id)
    }
    update(b)
    requestAnimationFrame(() => {
      if (host.isConnected) draw(true)
    })
    return Object.assign(host, { update })
  }

  function testReport(b: Part<"testReport">) {
    const title = el("h2")
    const totals = el("div", { class: "stats" })
    const query = el("input", { type: "search", placeholder: "搜索用例", "aria-label": "搜索用例" })
    const suite = el("select", { "aria-label": "测试套件" })
    const names = { failed: "失败", passed: "通过", skipped: "跳过" }
    const filter = el("select", { "aria-label": "测试状态" }, [
      option("", "全部状态"),
      ...Object.entries(names).map(([k, v]) => option(k, v)),
    ])
    const rows = el("div", { class: "cases" })
    const feedback = el("span", { role: "status" })
    const selected = new Set<string>(),
      open = new Set<string>()
    let limit = printing ? Number.MAX_SAFE_INTEGER : 50
    const retry = button("重跑选中失败项", () => {
      if (!selected.size) {
        feedback.textContent = "请先选择失败用例"
        return
      }
      const event = { component: b.id, revision: revision(), action: "rerun", runId: b.runId, selected: [...selected] }
      const confirm = button("确认重跑 " + selected.size + " 项", async () => {
        if (event.revision !== revision()) {
          feedback.textContent = "版本已更新，请重新选择"
          return
        }
        await dispatch(confirm, feedback, event)
      })
      feedback.replaceChildren(el("span", {}, event.selected.join("、") + " "), confirm)
    })
    const canRetry = b.id && enabled("rerun")
    const more = button("显示更多", () => {
      limit += 50
      draw()
    })
    function draw() {
      const list = b.cases.filter(
        (c) =>
          (!suite.value || suite.value === c.suite) &&
          (!filter.value || filter.value === c.status) &&
          c.name.toLowerCase().includes(query.value.trim().toLowerCase()),
      )
      more.hidden = list.length <= limit
      rows.replaceChildren(
        ...list.slice(0, limit).map((c) => {
          const line = el("details", { ...(open.has(c.id) ? { open: "" } : {}) }, [
            el("summary", {}, [
              el("b", { class: "case-" + c.status }, names[c.status]),
              c.name,
              c.durationMs === undefined ? null : label(c.durationMs.toFixed(1) + " ms"),
            ]),
            el("p", { class: "muted" }, c.suite),
            location(b, c, feedback),
            el("pre", {}, c.log || "此用例未提供日志"),
          ])
          line.ontoggle = () => (line.open ? open.add(c.id) : open.delete(c.id))
          const box = el("input", { type: "checkbox", "aria-label": "选择 " + c.name })
          box.checked = selected.has(c.id)
          box.onchange = () => {
            box.checked ? selected.add(c.id) : selected.delete(c.id)
            feedback.textContent = "已选 " + selected.size + " 项"
          }
          return el("div", { class: "case-row" }, [canRetry && c.status === "failed" && box, line])
        }),
      )
      if (!list.length) rows.append(label("没有匹配的用例"))
    }
    query.oninput =
      suite.onchange =
      filter.onchange =
        () => {
          limit = 50
          draw()
        }
    const host = el("section", { class: "panel column" }, [
      title,
      totals,
      el("div", { class: "controls" }, [query, suite, filter, canRetry && retry]),
      feedback,
      rows,
      more,
    ])
    const update = (next: Part<"testReport">) => {
      if (b.runId !== next.runId) {
        open.clear()
        selected.clear()
      }
      b = next
      for (const id of selected) if (!b.cases.some((c) => c.id === id && c.status === "failed")) selected.delete(id)
      feedback.textContent = ""
      title.textContent = b.title + " · " + b.runId
      const prior = suite.value
      const suites = [...new Set(b.cases.map((c) => c.suite))]
      suite.replaceChildren(option("", "全部套件"), ...suites.map((s) => option(s, s)))
      if (suites.includes(prior)) suite.value = prior
      const count = (k: string) => b.cases.filter((c) => c.status === k).length
      const ran = count("passed") + count("failed")
      totals.replaceChildren(
        ...[
          ["通过率（不含跳过）", ran ? ((count("passed") * 100) / ran).toFixed(1) + "%" : "—"],
          ...Object.entries(names).map(([k, v]) => [v, count(k)]),
        ].map(([k, v]) => el("div", { class: "stat" }, [el("strong", {}, v), label(String(k))])),
      )
      draw()
    }
    update(b)
    return Object.assign(host, { update })
  }
  return { dependencyGraph, testReport }
}

window.engineering = engineering
