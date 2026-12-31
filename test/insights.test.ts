import test from "node:test"
import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import path from "node:path"
import os from "node:os"
import fs from "node:fs/promises"
import { pathToFileURL } from "node:url"

test("offline comparison and trace, live decision preview, conflict and rejection",async t=>{
  const api=await import(pathToFileURL(path.resolve("dist/index.js")).href)
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),"canvas-review-"))
  t.after(()=>fs.rm(directory,{recursive:true,force:true}))
  const browser=await chromium.launch({channel:process.env.CANVAS_BROWSER||"chrome"})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:390,height:780}})
  page.setDefaultTimeout(6000)
  const errors:string[]=[]
  page.on("pageerror",e=>errors.push(e.message))
  const images=[]
  for(const build of ["A","B","C"]){
    if(build==="C")await page.setViewportSize({width:600,height:780})
    await page.setContent("<h1>Build "+build+"</h1>")
    images.push({build,device:"Chrome",src:"data:image/png;base64,"+(await page.screenshot()).toString("base64")})
  }
  await page.setViewportSize({width:390,height:780})
  const blocks=[
    {type:"screenshots",title:"验收",images},
    {type:"performance",title:"性能",baseline:"A",candidate:"B",unit:"ms",
      samples:[{label:"x",before:0,after:2},{label:"y",before:10,after:20}]},
    {type:"trace",title:"Trace",runId:"run",spans:[
      {name:"parent",id:"p",startMs:0,durationMs:10,status:"ok"},
      {name:"child",id:"c",parentId:"p",startMs:1,durationMs:5,status:"error",detail:"timeout"}]},
    {type:"chart",kind:"stacked",title:"Stack",labels:["x","y"],series:[{name:"A",values:[3,-1]},{name:"B",values:[5,-2]}]},
    {type:"approval",title:"配置",requestId:"review",scope:"仅记录",diff:"- A\n+ B",state:{"@path":"/state"}},
  ]
  const store=api.createStore(directory)
  const {id,url}=await store.start("Check",[{version:"1.0",createSurface:{
    surfaceId:"s",catalogId:"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",dataModel:{state:"pending"},
    components:[{id:"root",component:"Column",children:blocks.map(b=>b.type)},...blocks.map(block=>({
      id:block.type,component:"Block","@catalogId":"urn:a2canvas:catalog:1",block}))]}}])
  await page.context().setOffline(true)
  await page.goto(url)
  await page.locator(".capture-frame").first().waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  assert.equal(await page.getByRole("button",{name:"批准",exact:true}).count(),0)
  await page.getByLabel("标注内容").fill("检查间距")
  await page.locator(".capture-frame").first().click()
  const download=page.waitForEvent("download")
  await page.getByText("导出标注").click()
  const [mark]=JSON.parse(await fs.readFile(await (await download).path(),"utf8"))
  assert.equal(mark.build,"A")
  assert.equal(mark.width,390)
  assert.equal(mark.note,"检查间距")
  await page.getByLabel("对比模式").selectOption("1")
  await page.getByLabel("叠加分界").waitFor()
  await page.getByLabel("对比模式").selectOption("2")
  await page.getByText(/差异像素 [1-9]/).waitFor()
  await page.getByLabel("右侧截图").selectOption("2")
  await page.getByText(/分辨率不同/).waitFor()
  await page.getByLabel("性能图类型").selectOption("1")
  await page.locator("polygon").first().waitFor()
  await page.getByLabel("样本终点").press("Home")
  await page.getByText(/1 对样本/).waitFor()
  assert.equal(await page.locator("tbody tr").count(),1)
  await page.getByLabel("性能图类型").selectOption("2")
  assert.equal(await page.locator(".insights polyline").count(),0)
  const bars=page.locator(".chart").last().locator("rect[rx]")
  assert.equal(await bars.count(),4)
  assert.equal(await bars.nth(0).getAttribute("x"),await bars.nth(2).getAttribute("x"))
  await page.getByLabel("展开或折叠 parent").click()
  assert.equal(await page.locator(".trace-line").count(),1)
  await page.getByText("回放",{exact:true}).click()
  await page.getByText("timeout",{exact:true}).waitFor()
  await page.getByText("聚焦所选事件").click()
  await page.getByText(/1 – 6 ms/).waitFor()
  assert.equal(await page.locator(".trace-line").first().locator("span").innerText(),"5 ms")
  assert.equal(await page.locator(".flame-row button").last().evaluate(el=>(el as HTMLElement).style.width),"100%")
  await page.getByText("完整时间轴").click()
  assert.equal(await page.locator(".trace-line").first().locator("span").innerText(),"10 ms")
  await page.context().setOffline(false)
  const events:any[]=[]
  const live=await api.serveCanvas(id,()=>{},directory,{decision:async(e:any)=>{
    events.push(e)
    await store.apply(id,e.revision,"decision",[{version:"1.0",updateDataModel:{surfaceId:"s",path:"/state",value:"rejected"}}])
  }})
  t.after(()=>live.close())
  await page.goto(live.url)
  await page.getByText("批准",{exact:true}).click()
  await store.apply(id,1,"update",[{version:"1.0",updateDataModel:{surfaceId:"s",path:"/other",value:1}}])
  await page.getByText(/本机实时预览 · v2/).waitFor()
  await page.getByText("确认批准",{exact:true}).click()
  await page.getByText(/版本已变化/).waitFor()
  assert.equal(events.length,0)
  await page.getByLabel("审批意见").fill("需要复核")
  await page.getByText("拒绝",{exact:true}).click()
  await page.getByText("确认拒绝",{exact:true}).click()
  await page.getByText(/review · 已拒绝/).waitFor()
  assert.equal(events.length,1)
  assert.equal(events[0].note,"需要复核")
  assert.equal(events[0].decision,"reject")
  assert.deepEqual(errors,[])
})
