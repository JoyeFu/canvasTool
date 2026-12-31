import { chromium } from "playwright-core"
import fs from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { runtime } from "../scripts/runtime"
const { createStore, renderCanvas, serveCanvas } = runtime

const start = performance.now()
const spans = []
async function measure<T>(id: string, name: string, fn: () => Promise<T>, parentId = "report") {
  const span = { id, name, parentId, startMs: performance.now() - start, durationMs: 0, status: "ok" }
  spans.push(span)
  try {
    return await fn()
  } catch (e) {
    span.status = "error"
    throw e
  } finally {
    span.durationMs = performance.now() - start - span.startMs
  }
}
const sample = JSON.parse(await fs.readFile("examples/architecture.json", "utf8"))
const single = { title: sample.title, blocks: [sample.blocks[0]] }
const runId = new Date().toISOString()
const payload = await measure("capture", "浏览器截图", async () => {
  const browser = await chromium.launch({ channel: process.env.CANVAS_BROWSER || "chrome" })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 780 }, colorScheme: "light", offline: true })
    const images: { device: string; build: string; src: string }[] = []
    async function capture(id: string, device: string, build: string) {
      await measure(
        id,
        device + " · " + build,
        async () => {
          await page.mouse.move(0, 0)
          const bytes = await page.screenshot({ type: "png", animations: "disabled" })
          images.push({ device, build, src: "data:image/png;base64," + bytes.toString("base64") })
        },
        "capture",
      )
    }
    await page.setContent(renderCanvas(single))
    await capture("phone", "手机视口", "A · 全部阶段")
    await page.locator(".bar").first().click()
    await capture("filtered", "手机视口", "B · 仅集成")
    await page.setViewportSize({ width: 768, height: 780 })
    await capture("fold", "折叠屏视口", "B · 仅集成")
    await page.setViewportSize({ width: 1024, height: 780 })
    await capture("tablet", "平板视口", "B · 仅集成")
    return images
  } finally {
    await browser.close()
  }
})
const samples = await measure("bench", "HTML 生成耗时采样", async () => {
  const build = (doc: Parameters<typeof renderCanvas>[0]) => {
    const t = performance.now()
    Buffer.byteLength(renderCanvas(doc))
    return performance.now() - t
  }
  build(single)
  build(sample)
  const results = []
  for (let i = 0; i < 20; i++) {
    const pair = await measure(
      "pair" + i,
      "样本 " + (i + 1),
      async () => {
        if (i % 2) return { after: build(sample), before: build(single) }
        return { before: build(single), after: build(sample) }
      },
      "bench",
    )
    results.push({ label: String(i + 1), ...pair })
  }
  return results
})
spans.unshift({ id: "report", name: "采集报告数据", startMs: 0, durationMs: performance.now() - start, status: "ok" })
const requestId = randomUUID()
const directory = "out/insights"
const store = createStore(directory)
const block = (id: string, block: object) => ({ id, component: "Block", "@catalogId": "urn:a2canvas:catalog:1", block })
const steps = [
  {
    id: "intro",
    component: "Text",
    text: "同一示例页面在不同视口和过滤条件下的实际浏览器截图。A、B 表示显示状态，不代表产品版本。",
  },
  block("captures", { type: "screenshots", title: "构建看板 · 视口对比", images: payload }),
  {
    id: "method",
    component: "Text",
    text: "本机 Node.js 交替生成两种 HTML 并计算字节数。每组 20 次，统计包含库内嵌的耗时，不包含磁盘写入和浏览器绘制。两份报告内容不同，结果用于展示工作量差异。",
  },
  block("perf", {
    type: "performance",
    title: "生成离线页面",
    unit: "ms",
    baseline: "单个看板",
    candidate: "含 Mermaid 的完整报告",
    samples,
  }),
  block("profile", { type: "trace", title: "采集过程", runId, spans }),
  block("decision", {
    type: "approval",
    title: "示例配置评审",
    scope: "仅记录评审意见，不改动实际配置",
    requestId,
    diff: "- defaultStage: all\n+ defaultStage: integration",
    state: { "@path": "/state" },
    note: { "@path": "/note" },
  }),
]
const report = await store.start("A2Canvas · 体验与性能检查", [
  {
    version: "1.0",
    createSurface: {
      surfaceId: "report",
      catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
      components: [{ id: "root", component: "Column", children: steps.map((s) => s.id) }, ...steps],
      dataModel: { state: "pending", note: "" },
    },
  },
])
await fs.copyFile(report.filePath, "out/insights.html")
console.log("out/insights.html", payload.length, "captures", samples.length, "paired samples", spans.length, "spans")
if (process.argv.includes("--live")) {
  const session = await serveCanvas(report.id, () => {}, directory, {
    decision: async (event) => {
      if (
        event.action !== "decision" ||
        event.requestId !== requestId ||
        event.component !== "decision" ||
        event.revision !== report.revision
      )
        throw Error("Stale decision")
      const state = event.decision === "approve" ? "approved" : "rejected"
      const changes = { state, note: event.note, reviewedAt: new Date().toISOString() }
      await store.apply(
        report.id,
        event.revision,
        requestId,
        Object.entries(changes).map(([k, value]) => ({
          version: "1.0",
          updateDataModel: { surfaceId: "report", path: "/" + k, value },
        })),
      )
    },
  })
  console.log(session.url)
}
