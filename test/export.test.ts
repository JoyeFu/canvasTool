import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import { unzipSync, strFromU8 } from "fflate"
import test from "node:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"

const api=await import(pathToFileURL(path.resolve("dist/index.js")).href)
const block={
  type:"table",title:"Data",columns:["label","price","restricted"],exportColumns:["label","price"],
  rows:Array.from({length:32},(_,i)=>[i===0?"=SUM(A1)":"item "+i,i-2,"secret-field-"+i]),
}
const doc={title:"Export",blocks:[{type:"tabs",tabs:[{label:"Details",blocks:[block]}]}]}
async function fixture(t:test.TestContext) {
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),"canvas-data-"))
  t.after(()=>fs.rm(directory,{recursive:true,force:true}))
  const store=api.createStore(directory)
  return {directory,store,...await store.create(api.CanvasDocument.parse(doc))}
}
async function checkExcel(file:string){
  const zip=unzipSync(await fs.readFile(file))
  const sheet=strFromU8(zip["xl/worksheets/sheet1.xml"])
  const strings=strFromU8(zip["xl/sharedStrings.xml"])
  assert.doesNotMatch(strings,/secret-field|restricted/)
  assert.match(strings,/=SUM\(A1\)/)
  assert.doesNotMatch(sheet,/<f[ >]/)
  assert.match(sheet,/<v>-2<\/v>/)
  assert.match(sheet,/autoFilter ref="A1:B33"/)
  assert.match(sheet,/state="frozen"/)
}
test("data tools enforce revision, allowed fields and typed spreadsheet cells",async t=>{
  const {directory,store,id}=await fixture(t)
  const tool=api.createTools({directory,open:false}).find((x:{name:string})=>x.name==="canvas_export_data")
  const data=(input:object)=>tool.run({id,...input})
  assert.equal((await data({})).tables.length,1)
  const meta=await data({table:1})
  assert.deepEqual(meta.columns,["label","price"])
  assert.equal(meta.preview.length,5)
  assert.equal((await data({table:1,search:"secret-field"})).rows,0)
  for (const columns of [["restricted"],["missing"],["price","price"]]) await assert.rejects(data({table:1,columns}))
  await assert.rejects(data({table:1,format:"csv"}),/revision/)
  assert.throws(()=>api.CanvasDocument.parse({title:"X",blocks:[{...block,exportColumns:["missing"]}]}),/Export columns/)
  const exportFile=async(format:string)=>(await data({table:1,format,revision:1})).filePath
  await checkExcel(await exportFile("xlsx"))
  const csv=await fs.readFile(await exportFile("csv"),"utf8")
  assert.match(csv,/"'=SUM\(A1\)","-2"/)
  assert.doesNotMatch(csv,/secret-field|restricted/)
  const html=await fs.readFile(await exportFile("html"),"utf8")
  assert.doesNotMatch(html,/secret-field-/)
  await store.update(id,doc)
  await assert.rejects(exportFile("xlsx"),/conflict/)
})
test("offline preview respects filters, pages and explicit field selection",async t=>{
  const {url}=await fixture(t)
  const browser=await chromium.launch({channel:process.env.CANVAS_BROWSER||"chrome"})
  t.after(()=>browser.close())
  const page=await browser.newPage({offline:true,viewport:{width:390,height:780}})
  page.setDefaultTimeout(5000)
  const errors:string[]=[]
  page.on("pageerror",e=>errors.push(e.message))
  await page.goto(url)
  await page.getByRole("searchbox").fill("item")
  await page.getByText("下一页",{exact:true}).click()
  const trigger=page.getByRole("button",{name:"导出数据"})
  await trigger.click()
  const dialog=page.getByRole("dialog")
  await dialog.getByText(/31 行 · 2 列/).waitFor()
  assert.doesNotMatch(await dialog.innerText(),/restricted|secret-field/)
  await dialog.getByLabel("导出范围").selectOption("page")
  await dialog.getByLabel("price").uncheck()
  await dialog.getByText(/6 行 · 1 列/).waitFor()
  await dialog.getByLabel("导出格式").selectOption("csv")
  const download=async()=>{
    const ready=page.waitForEvent("download")
    await dialog.getByText("确认下载").click()
    return (await ready).path()
  }
  const csv=await fs.readFile(await download(),"utf8")
  assert.equal(csv.split("\r\n").length,7)
  assert.match(csv,/item 26/)
  assert.doesNotMatch(csv,/price|restricted/)
  await trigger.click()
  await dialog.getByLabel("导出范围").selectOption("all")
  await dialog.getByLabel("导出格式").selectOption("xlsx")
  await checkExcel(await download())
  assert.deepEqual(errors,[])
})
