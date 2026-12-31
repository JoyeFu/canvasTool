import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import { readFile, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import test from "node:test"

test("offline snapshot, live updates, scoped selection and restore", async t => {
  const api = await import(pathToFileURL(path.resolve("dist/index.js")).href)
  const directory = await mkdtemp(path.join(os.tmpdir(), "a2canvas-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = api.createStore(directory)
  const input = JSON.parse(await readFile("examples/a2canvas.json", "utf8"))
  const created = await store.start(input.title, input.messages)
  const events: any[] = []
  const bridge = await api.serveCanvas(created.id, (e: any) => { events.push(e) }, directory)
  t.after(() => bridge.close())
  const preview = await bridge.preview()
  const html = await (await fetch(preview.url)).text()
  assert.ok(!html.includes("connect-src 'self'"))
  assert.equal((await fetch(preview.url, { method:"POST" })).status, 404)
  preview.revoke()
  assert.equal((await fetch(preview.url)).status, 404)
  const browser = await chromium.launch({ channel: process.env.CANVAS_BROWSER || "chrome" })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 860 } })
  page.setDefaultTimeout(7000)
  const errors: string[] = []
  page.on("pageerror", e => errors.push(e.message))
  await page.goto(created.url)
  await page.getByText("离线快照 · 只读").waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.goto(bridge.url)
  const search = page.getByRole("searchbox")
  await search.fill("集成")
  assert.equal(await page.locator("tbody tr").count(), 1)
  await search.fill("")
  await page.locator("th button").last().click()
  assert.equal(await page.locator("tbody td").first().innerText(), "检查")
  await search.focus()
  const update = (path: string, value: unknown) => ({ version: "1.0", updateDataModel: { surfaceId: "build", path, value } })
  await store.apply(created.id, 1, "batch", [update("/summary", "42 次失败"), update("/rows/0/1", 28)])
  await page.getByText("42 次失败").waitFor()
  assert.equal(await search.evaluate(el => el === document.activeElement), true)
  assert.equal(await page.locator("tbody td").first().innerText(), "检查")
  assert.equal(await page.locator("tbody td").last().innerText(), "28")
  await page.getByRole("checkbox").first().check()
  await page.getByRole("checkbox").last().check()
  await page.getByText("提交选中问题").click()
  await page.getByText("已提交 2 项").waitFor()
  assert.deepEqual(events, [{ id: created.id, revision: 2, component: "review", selected: ["i1", "i3"] }])
  await page.getByText("提交选中问题").click()
  await page.getByText(/版本过期/).waitFor()
  const send = (revision: number) => fetch(bridge.url + "select", { method: "POST",
    headers: { "Content-Type": "application/json", Origin: new URL(bridge.url).origin },
    body: JSON.stringify({ component: "review", revision, selected: ["fake"] }) })
  assert.equal((await send(1)).status, 409)
  assert.equal((await send(2)).status, 400)
  assert.equal(events.length, 1)
  await store.apply(created.id, 2, "reply", [update("/issues/0/suggestion", "检查等待条件"), update("/issues/2/suggestion", "统一检查配置")])
  await page.getByText("统一检查配置").waitFor()
  assert.equal(await page.locator("pre").count(), 2)
  await store.restore(created.id, 3, 1)
  await page.getByText("45 次失败").waitFor()
  assert.equal(await page.locator("pre").count(), 0)
  const report = JSON.parse(await readFile("examples/architecture.json", "utf8"))
  report.blocks.push({ type:"mermaid", text:"unsupported diagram" }, { type:"markdown", text:"<script>alert(1)</script>" })
  const offline = await store.create(api.CanvasDocument.parse(report))
  await page.context().setOffline(true)
  await page.goto(offline.url)
  await page.locator("img").waitFor()
  assert.ok(await page.locator("img").evaluate(img => (img as HTMLImageElement).naturalWidth > 0))
  await page.getByText(/已显示源码/).waitFor()
  await page.getByText("4 条记录 · 合计 45 次").waitFor()
  await page.locator(".bar").first().click()
  assert.equal(await page.locator("tbody tr").count(), 2)
  await page.getByText("2 条记录 · 合计 31 次").waitFor()
  assert.ok(await page.locator(".hljs-addition").count())
  const host = await browser.newPage()
  host.on("pageerror", e => errors.push(e.message))
  await host.route("https://host.test/", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }))
  await host.goto("https://host.test/")
  host.setDefaultTimeout(5000)
  const snapshot = await store.read(created.id)
  await host.evaluate(({ html, snapshot }) => {
    const frame = document.createElement("iframe")
    window.addEventListener("message", e => {
      if (e.source !== frame.contentWindow) return
      const { id, method, params } = e.data
      let response: object
      if (method === "ui/initialize") response = { id, result: {
        protocolVersion: params.protocolVersion, hostInfo: { name: "fixture", version: "1" },
        hostCapabilities: { updateModelContext: { text: {} } }, hostContext: {},
      } }
      else if (method === "ui/notifications/initialized")
        response = { method: "ui/notifications/tool-result", params: { content: [], _meta: { canvas: snapshot } } }
      else if (method === "ui/update-model-context") {
        document.title = params.content[0].text
        response = { id, result: {} }
      } else return
      frame.contentWindow!.postMessage({ jsonrpc: "2.0", ...response }, "*")
    })
    frame.srcdoc = html
    document.body.appendChild(frame)
  }, { html: api.renderCanvas({ title:"Canvas", blocks:[] }, "app"), snapshot })
  const frame = host.frameLocator("iframe")
  await frame.getByRole("checkbox").first().check()
  await frame.getByText("提交选中问题").click()
  await frame.getByText("已添加到对话上下文").waitFor()
  assert.deepEqual(JSON.parse(await host.title()).selected, ["i1"])
  await page.context().setOffline(false)
  const { workflow } = await import(pathToFileURL(path.resolve("examples/workflow.ts")).href)
  const demo = await workflow(directory, 1600)
  t.after(() => demo.close())
  await page.goto(demo.url)
  await page.getByText("预览参数").click()
  assert.equal(await page.getByText("确认提交").count(), 0)
  await page.getByLabel("目录", {exact:true}).selectOption("test")
  await page.getByLabel("显示文件数").fill("2")
  await page.getByLabel("备注").fill("检查测试")
  await page.getByText("预览参数").click()
  await page.getByText("确认提交").click()
  await page.getByText("取消任务").click()
  await page.getByText(/已取消 ·/).waitFor()
  const cancelled = await store.read(demo.id)
  assert.equal(cancelled.surface.data.job.state, "cancelled")
  await page.getByText("重试任务").click()
  await page.getByText(/已完成 ·/).waitFor({ timeout: 20000 })
  const finished = await store.read(demo.id)
  assert.notEqual(cancelled.surface.data.job.runId, finished.surface.data.job.runId)
  assert.equal(finished.surface.data.rows.length, 2)
  assert.equal(await page.getByLabel("备注").inputValue(), "检查测试")
  const sent: string[] = []
  const suite = api.createSuiteHost({ directory, workspace: process.cwd(), openLive: async (url:string) => { sent.push(url) },
    openSource: async (p:string, line:number) => { sent.push(p + ":" + line) }, select:async () => {} })
  t.after(() => suite.dispose())
  await suite.open({ canvas:finished })
  await suite.open({ canvas:finished })
  assert.equal(sent[0],sent[1])
  await page.goto(sent[0])
  await page.getByText("src/index.ts:1").click()
  await page.getByText("请求已送达宿主").waitFor()
  assert.equal(sent[2], path.resolve("src/index.ts") + ":1")
  const blocks = [
    { type:"dependencyGraph",title:"Modules",nodes:["Alpha","Beta","Gamma"].map(id=>({id,label:id})),
      edges:[{from:"Alpha",to:"Beta"},{from:"Beta",to:"Alpha"},{from:"Beta",to:"Gamma"}] },
    { type:"testReport",title:"Suite",runId:"r1",cases:[
      {id:"f1",name:"compile",suite:"Build",status:"failed",log:"missing dependency"},
      {id:"f2",name:"integration",suite:"CI",status:"passed"}] },
  ]
  const engineering=await store.start("Engineering",[{version:"1.0",createSurface:{
    surfaceId:"demo",catalogId:"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
    components:[{id:"root",component:"Column",children:["g","tests"]},...blocks.map((block,i)=>({
      id:i?"tests":"g",component:"Block","@catalogId":"urn:a2canvas:catalog:1",block}))]}}])
  const reruns:any[]=[]
  const live=await api.serveCanvas(engineering.id,()=>{},directory,{rerun:(e:unknown)=>reruns.push(e)})
  t.after(()=>live.close())
  await page.goto(live.url)
  await page.getByLabel("依赖范围").selectOption("cycles")
  assert.equal(await page.locator(".map-viewport g").count(),2)
  await page.locator('.map-viewport g[aria-label="Beta"]').click()
  assert.equal(await page.getByLabel("定位模块").inputValue(),"Beta")
  await page.getByLabel("依赖范围").selectOption("out")
  assert.equal(await page.locator(".map-viewport g").count(),3)
  await page.getByText("适应窗口").click()
  await page.getByLabel("测试状态").selectOption("failed")
  assert.equal(await page.locator(".case-row").count(),1)
  await page.locator(".case-row summary").click()
  await page.getByText("missing dependency").waitFor()
  await page.getByLabel("选择 compile").check()
  await page.getByText("重跑选中失败项").click()
  assert.equal(reruns.length,0)
  await page.getByText("确认重跑 1 项").click()
  await page.getByText("请求已送达宿主").waitFor()
  assert.deepEqual(reruns[0].selected,["f1"])
  assert.deepEqual(errors, [])
})
