type Span = Part<"trace">["spans"][number]
import type { Part, UI, Child, Click } from "./types"
export const insights = ({ el, chart, table, enabled, dispatch, revision, printing }: Omit<UI, "svg">) => {
  const button = (text: string, onclick: Click) => el("button", { type: "button", onclick }, text)
  const muted = (text: string) => el("span", { class: "muted" }, text)
  const row = (...children: Child[]) => el("div", { class: "controls" }, children)
  const panel = (...children: Child[]) => el("section", { class: "panel column insights" }, children)
  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
  const stats = (items: [string, string][]) =>
    el(
      "div",
      { class: "stats" },
      items.map(([name, value]) => el("div", { class: "stat" }, [el("strong", {}, value), muted(name)])),
    )
  function select(label: string, items: string[]) {
    return el(
      "select",
      { "aria-label": label },
      items.map((name, i) => el("option", { value: i }, name)),
    )
  }
  const slider = (name: string, max: number, value: number) =>
    el("input", { type: "range", min: 0, max, value, "aria-label": name })
  function screenshots(b: Part<"screenshots">) {
    if (printing)
      return panel(
        el("h2", {}, b.title),
        ...b.images.map((i) =>
          el("div", { class: "print-capture" }, [
            el("b", {}, i.device + " · " + i.build),
            el("img", { src: i.src, alt: i.device }),
          ]),
        ),
      )
    const titles = b.images.map((i) => i.device + " · " + i.build)
    const left = select("左侧截图", titles),
      right = select("右侧截图", titles)
    right.selectedIndex = 1
    const mode = select("对比模式", ["并排", "滑动叠加", "像素差异"])
    const split = slider("叠加分界", 100, 50)
    const area = el("div", { class: "capture-area" })
    const note = el("input", { type: "text", placeholder: "标注内容", maxLength: 200, "aria-label": "标注内容" })
    const status = el("div", { class: "muted", role: "status" })
    const list = el("ol")
    const marks: {
      device: string
      build: string
      width: number
      height: number
      x: number
      y: number
      note: string
    }[] = []
    let generation = 0
    const save = button("导出标注", () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(marks, null, 2)], { type: "application/json" }))
      el("a", { download: "annotations.json", href: url }).click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
    function updateNotes() {
      save.disabled = !marks.length
      list.replaceChildren(
        ...marks.map((m, i) =>
          el("li", {}, [
            m.device + " · " + m.build + " (" + m.x + ", " + m.y + ") " + m.note + " ",
            button("移除", () => {
              marks.splice(i, 1)
              draw()
            }),
          ]),
        ),
      )
    }
    async function draw() {
      const token = ++generation
      area.replaceChildren()
      updateNotes()
      split.hidden = true
      const a = left.selectedIndex,
        c = right.selectedIndex
      if (a === c) {
        status.textContent = "请选择两张不同截图"
        return
      }
      status.textContent = "读取截图…"
      const pics = [a, c].map((i) => el("img", { src: b.images[i].src, alt: titles[i], draggable: "false" }))
      try {
        await Promise.all(pics.map((p) => p.decode()))
      } catch {
        if (token === generation) status.textContent = "无法解码截图"
        return
      }
      if (token !== generation) return
      const [first, last] = pics
      const w = first.naturalWidth,
        h = first.naturalHeight
      const aligned = w === last.naturalWidth && h === last.naturalHeight
      const overlay = mode.selectedIndex > 0 && aligned
      const dimensions = (p: HTMLImageElement) => p.naturalWidth + " × " + p.naturalHeight
      const caption = (i: number, p: HTMLImageElement) => el("b", {}, titles[i] + " · " + dimensions(p))
      area.classList.toggle("paired", !overlay)
      status.textContent =
        !aligned && mode.selectedIndex > 0
          ? "分辨率不同，已改为并排展示，避免拉伸误判。"
          : "填写标注后点击截图，坐标按原始像素记录。"
      const frame = (i: number, p: HTMLImageElement) => {
        const box = el("div", { class: "capture-frame" }, p)
        box.onclick = (e) => {
          if (!note.value.trim()) {
            note.focus()
            return
          }
          const rect = box.getBoundingClientRect()
          const x = Math.max(
            0,
            Math.min(p.naturalWidth - 1, Math.floor(((e.clientX - rect.left) * p.naturalWidth) / rect.width)),
          )
          const y = Math.max(
            0,
            Math.min(p.naturalHeight - 1, Math.floor(((e.clientY - rect.top) * p.naturalHeight) / rect.height)),
          )
          const { device, build } = b.images[i]
          marks.push({ device, build, width: p.naturalWidth, height: p.naturalHeight, x, y, note: note.value.trim() })
          note.value = ""
          draw()
        }
        marks.forEach((m, k) => {
          if (m.device !== b.images[i].device || m.build !== b.images[i].build) return
          const pin = el("span", { class: "capture-pin", title: m.note }, String(k + 1))
          pin.style.left = (m.x / p.naturalWidth) * 100 + "%"
          pin.style.top = (m.y / p.naturalHeight) * 100 + "%"
          box.append(pin)
        })
        return box
      }
      if (!overlay) {
        area.append(
          el("div", {}, [caption(a, first), frame(a, first)]),
          el("div", {}, [caption(c, last), frame(c, last)]),
        )
        return
      }
      const box = frame(c, last)
      area.append(el("div", {}, [caption(c, last), box]))
      status.textContent = "标注归属右侧构建。"
      if (mode.selectedIndex === 1) {
        split.hidden = false
        first.className = "capture-layer"
        box.append(first)
        split.oninput = () => {
          first.style.clipPath = "inset(0 " + (100 - Number(split.value)) + "% 0 0)"
        }
        split.dispatchEvent(new Event("input"))
        return
      }
      if (w * h > 8000000) {
        status.textContent = "超过 800 万像素，已保留右侧原图。"
        return
      }
      const canvas = el("canvas", { width: w, height: h, class: "capture-layer" })
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      function pixels(img: HTMLImageElement) {
        ctx.clearRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0)
        return ctx.getImageData(0, 0, w, h)
      }
      const ref = pixels(first).data,
        output = pixels(last),
        data = output.data
      let count = 0
      for (let k = 0; k < data.length; k += 4) {
        if (
          ref[k] !== data[k] ||
          ref[k + 1] !== data[k + 1] ||
          ref[k + 2] !== data[k + 2] ||
          ref[k + 3] !== data[k + 3]
        ) {
          count++
          data[k] = 230
          data[k + 1] = 63
          data[k + 2] = 96
          data[k + 3] = 255
        } else data[k + 3] = 70
      }
      ctx.putImageData(output, 0, 0)
      box.append(canvas)
      last.style.visibility = "hidden"
      status.textContent =
        "差异像素 " + fmt(count) + " / " + fmt(w * h) + " · " + fmt((count * 100) / (w * h)) + "% · 标注归属右侧构建"
    }
    left.onchange = right.onchange = mode.onchange = draw
    draw()
    return panel(el("h2", {}, b.title), row(left, right, mode, split), row(note, save), status, area, list)
  }
  function performanceReport(b: Part<"performance">) {
    const from = slider("样本起点", b.samples.length - 1, 0),
      to = slider("样本终点", b.samples.length - 1, b.samples.length - 1)
    const range = muted("")
    const summary = el("div")
    const graph = el("div")
    const detail = table({ columns: ["样本", b.baseline, b.candidate, "差值"], rows: [] })
    const kind = select("性能图类型", ["折线", "面积", "散点", "分组柱状"])
    function refresh() {
      const samples = b.samples.slice(+from.value, +to.value + 1)
      const quantile = (key: "before" | "after", q: number) => {
        const sorted = samples.map((s) => s[key]).sort((a, b) => a - b)
        return sorted[Math.ceil(sorted.length * q) - 1]
      }
      const before = quantile("before", 0.95),
        after = quantile("after", 0.95)
      range.textContent = samples[0].label + " — " + samples.at(-1)!.label + " · " + samples.length + " 对样本"
      const val = (v: number) => fmt(v) + " " + b.unit
      summary.replaceChildren(
        stats([
          [b.baseline + " P95", val(before)],
          [b.candidate + " P95", val(after)],
          ["P95 变化", before === 0 ? "—" : fmt(((after - before) * 100) / before) + "%"],
          [b.candidate + " P50", val(quantile("after", 0.5))],
        ]),
      )
      graph.replaceChildren(
        chart({
          kind: (["line", "area", "scatter", "bar"] as const)[kind.selectedIndex],
          unit: b.unit,
          title: b.title,
          labels: samples.map((s) => s.label),
          series: [
            { name: b.baseline, values: samples.map((s) => s.before) },
            { name: b.candidate, values: samples.map((s) => s.after) },
          ],
        }),
      )
      detail.update({
        columns: ["样本", b.baseline, b.candidate, "差值"],
        rows: samples.map((s) => [s.label, s.before, s.after, s.after - s.before]),
      })
    }
    from.oninput = () => {
      if (+to.value < +from.value) to.value = from.value
      refresh()
    }
    to.oninput = () => {
      if (+from.value > +to.value) from.value = to.value
      refresh()
    }
    kind.onchange = refresh
    refresh()
    return panel(
      el("h2", {}, b.title),
      row(
        range,
        kind,
        button("重置区间", () => {
          from.value = "0"
          to.value = to.max
          refresh()
        }),
      ),
      row("起点", from, "终点", to),
      summary,
      graph,
      detail,
    )
  }
  function trace(b: Part<"trace">) {
    const all = [...b.spans].sort((a, b) => a.startMs - b.startMs)
    const end = Math.max(0, ...all.map((s) => s.startMs + s.durationMs))
    let sorted = all,
      lo = 0,
      hi = end
    const flame = el("div", { class: "flame" })
    const windowLabel = muted("")
    const inside = (s: Span) =>
      (lo === 0 && hi === end) ||
      (s.durationMs === 0 ? s.startMs >= lo && s.startMs < hi : s.startMs < hi && s.startMs + s.durationMs > lo)
    const duration = (s: Span) => Math.max(0, Math.min(hi, s.startMs + s.durationMs) - Math.max(lo, s.startMs))
    const position = (s: Span) => ((Math.max(lo, s.startMs) - lo) / (hi - lo || 1)) * 100 + "%"
    const width = (s: Span) => (duration(s) / (hi - lo || 1)) * 100 + "%"
    const children = new Map<string | undefined, Span[]>()
    for (const s of sorted) {
      if (!children.has(s.parentId)) children.set(s.parentId, [])
      children.get(s.parentId)!.push(s)
    }
    const tree = el("div", { class: "trace-tree" })
    const detail = el("div", { class: "callout", tone: "info" })
    const cursor = slider("事件序号", sorted.length - 1, 0)
    const stamp = muted("")
    const collapsed = new Set()
    let timer: ReturnType<typeof setInterval> | undefined
    function show(span: Span) {
      cursor.value = String(sorted.indexOf(span))
      stamp.textContent = +cursor.value + 1 + " / " + sorted.length + " · " + fmt(span.startMs) + " ms"
      detail.replaceChildren(
        el("b", {}, span.name + " · " + span.status + " · " + fmt(span.durationMs) + " ms"),
        muted("ID " + span.id + (span.parentId ? " · 上级 " + span.parentId : "")),
        el("p", {}, span.detail || ""),
      )
      for (const container of [tree, flame])
        container
          .querySelectorAll<HTMLElement>("[data-span]")
          .forEach((node) => node.setAttribute("aria-pressed", String(node.dataset.span === span.id)))
      zoom.disabled = !span.durationMs
    }
    function render() {
      tree.replaceChildren()
      flame.replaceChildren()
      const levels: { end: number; node: HTMLElement }[][] = []
      windowLabel.textContent = fmt(lo) + " – " + fmt(hi) + " ms · " + sorted.length + " 个事件"
      function addFlame(s: Span, depth: number) {
        const tracks = (levels[depth] ??= [])
        let track = tracks.find((t) => t.end <= s.startMs)
        if (!track) {
          track = { end: 0, node: el("div", { class: "flame-row" }) }
          tracks.push(track)
        }
        track.end = s.startMs + s.durationMs
        const item = button(s.name, () => show(s))
        item.dataset.span = s.id
        item.title = s.name + " · " + fmt(duration(s)) + " ms"
        item.className = "flame-" + s.status
        item.style.left = position(s)
        item.style.width = width(s)
        track.node.append(item)
      }
      function append(parent: string | undefined, depth: number) {
        for (const s of children.get(parent) || []) {
          if (!inside(s)) continue
          addFlame(s, depth)
          const toggle = button(collapsed.has(s.id) ? "＋" : "−", () => {
            if (collapsed.has(s.id)) collapsed.delete(s.id)
            else collapsed.add(s.id)
            render()
          })
          toggle.disabled = !children.has(s.id)
          toggle.setAttribute("aria-label", "展开或折叠 " + s.name)
          const name = button(s.name, () => show(s))
          name.className = "trace-name"
          name.dataset.span = s.id
          name.title = s.name
          const indent = el("div", {}, [toggle, name])
          indent.style.paddingLeft = Math.min(80, depth * 12) + "px"
          const bar = el("i", { class: "trace-" + s.status })
          bar.style.left = position(s)
          bar.style.width = width(s)
          const track = button("", () => show(s))
          track.className = "trace-track"
          track.setAttribute("aria-label", s.name + " · " + fmt(s.durationMs) + " ms")
          track.append(bar)
          tree.append(el("div", { class: "trace-line" }, [indent, track, muted(fmt(duration(s)) + " ms")]))
          if (!collapsed.has(s.id)) append(s.id, depth + 1)
        }
      }
      append(undefined, 0)
      for (const tracks of levels) for (const t of tracks) flame.append(t.node)
      show(sorted[+cursor.value])
    }
    const stop = () => {
      clearInterval(timer)
      timer = undefined
      play.textContent = "回放"
    }
    const play = button("回放", () => {
      if (timer) {
        stop()
        return
      }
      if (+cursor.value === sorted.length - 1) show(sorted[0])
      if (collapsed.size) {
        collapsed.clear()
        render()
      }
      play.textContent = "暂停"
      timer = setInterval(() => {
        if (!tree.isConnected || +cursor.value >= sorted.length - 1) stop()
        else show(sorted[+cursor.value + 1])
      }, 600)
    })
    function focus(span?: Span) {
      stop()
      lo = span?.startMs ?? 0
      hi = span ? span.startMs + span.durationMs : end
      sorted = all.filter(inside)
      cursor.max = String(sorted.length - 1)
      cursor.value = String(span ? sorted.indexOf(span) : 0)
      collapsed.clear()
      render()
    }
    const zoom = button("聚焦所选事件", () => focus(sorted[+cursor.value]))
    cursor.oninput = () => {
      stop()
      show(sorted[+cursor.value])
    }
    render()
    return panel(
      el("h2", {}, b.title),
      muted("运行 " + b.runId + " · " + fmt(end) + " ms · 按事件顺序回放"),
      row(play, cursor, stamp),
      detail,
      row(
        zoom,
        button("完整时间轴", () => focus()),
        windowLabel,
      ),
      muted("时间火焰图 · 横轴为时间，层级向下展开"),
      flame,
      muted("调用树 · 右侧为区间内耗时"),
      tree,
    )
  }

  function approval(b: Part<"approval">) {
    const state = { pending: "待审批", approved: "已批准", rejected: "已拒绝" }
    const feedback = el("span", { role: "status" })
    const container = panel(
      el("h2", {}, b.title),
      muted(b.requestId + " · " + state[b.state]),
      el("strong", {}, b.scope),
      el("pre", {}, b.diff),
    )
    if (b.state !== "pending" || !enabled("decision")) {
      container.append(muted(b.note || (b.state === "pending" ? "当前环境只读，无法审批" : "决定已记录")))
      return container
    }
    const note = el("textarea", { "aria-label": "审批意见", placeholder: "审批意见（可选）", maxlength: 500 })
    const confirm = el("div")
    function review(decision: "approve" | "reject") {
      const event = {
        component: b.id,
        revision: revision(),
        requestId: b.requestId,
        action: "decision",
        decision,
        note: note.value.trim(),
      }
      const yes = button(decision === "approve" ? "确认批准" : "确认拒绝", async () => {
        if (event.revision !== revision()) {
          confirm.replaceChildren()
          feedback.textContent = "版本已变化，请重新核对"
          return
        }
        approve.disabled = reject.disabled = note.disabled = true
        const accepted = await dispatch(yes, feedback, event)
        confirm.replaceChildren()
        if (!accepted) approve.disabled = reject.disabled = note.disabled = false
      })
      confirm.replaceChildren(
        row(
          "v" + event.revision + " · " + b.scope,
          yes,
          button("返回", () => confirm.replaceChildren()),
        ),
      )
    }
    const approve = button("批准", () => review("approve")),
      reject = button("拒绝", () => review("reject"))
    note.oninput = () => confirm.replaceChildren()
    container.append(note, row(approve, reject), confirm, feedback)
    return container
  }
  return { screenshots, performance: performanceReport, trace, approval }
}

window.insights = insights
