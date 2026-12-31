import test from "node:test"
import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import path from "node:path"
import os from "node:os"
import fs from "node:fs/promises"
import { pathToFileURL } from "node:url"

test("offline planning widgets, live tabs, and PDF export",async t=>{
  const api=await import(pathToFileURL(path.resolve("dist/index.js")).href)
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),"canvas-plan-"))
  t.after(()=>fs.rm(directory,{recursive:true,force:true}))
  const store=api.createStore(directory)
  const doc=api.getTemplate("release")
  const report=await store.create(doc)
  const browser=await chromium.launch({channel:process.env.CANVAS_BROWSER||"chrome"})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:390,height:780},offline:true})
  page.setDefaultTimeout(6000)
  const errors:string[]=[]
  page.on("pageerror",e=>errors.push(e.message))
  await page.goto(report.url)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  await page.locator(".schedule-item").nth(3).click()
  assert.equal(await page.locator(".predecessor").count(),2)
  await page.getByRole("button",{name:/折叠屏.*同步/}).click()
  await page.getByText(/折叠屏 \/ 同步 · 88/).waitFor()
  assert.equal(await page.locator("tbody tr").filter({hasText:"类型变化"}).count(),1)
  await page.getByRole("tab",{name:"发布配置"}).click()
  const query=page.getByPlaceholder("搜索字段或值")
  await query.fill("pauseOnError")
  await page.getByText("pauseOnError",{exact:true}).waitFor()
  assert.equal(await page.getByText("targets",{exact:true}).count(),0)
  await page.getByText("收起子项").click()
  await page.getByText("全部展开").click()
  await page.getByText("targets",{exact:true}).waitFor()
  const pdf=await api.exportPdf(report.id,directory)
  assert.equal((await fs.readFile(pdf.filePath)).subarray(0,5).toString(),"%PDF-")
  assert.equal(pdf.revision,1)
  const liveDoc=await store.start("Live tabs",[{version:"1.0",createSurface:{
    surfaceId:"s",catalogId:"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
    components:[{id:"root",component:"Tabs",tabs:[{title:"A",child:"a"},{title:"B",child:"b"}]},
      {id:"a",component:"Text",text:{"@path":"/v"}},
      {id:"b",component:"Block","@catalogId":"urn:a2canvas:catalog:1",block:doc.blocks.at(-1).tabs[1].blocks[0]}],
    dataModel:{v:"hello"}}}])
  const session=await api.serveCanvas(liveDoc.id,()=>{},directory)
  t.after(()=>session.close())
  await page.context().setOffline(false)
  await page.goto(session.url)
  await page.getByRole("tab",{name:"B",exact:true}).click()
  await query.fill("release")
  await store.apply(liveDoc.id,1,"next",[{version:"1.0",updateDataModel:{surfaceId:"s",path:"/v",value:"world"}}])
  await page.getByText(/本机实时预览 · v2/).waitFor()
  assert.equal(await query.inputValue(),"release")
  assert.ok(await query.evaluate(el=>document.activeElement===el))
  await page.getByRole("tab",{name:"A",exact:true}).click()
  await page.getByText("world",{exact:true}).waitFor()
  assert.deepEqual(errors,[])
})
