import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import readline from "node:readline"
import test from "node:test"
import { pathToFileURL } from "node:url"

const load = (file: string) => import(pathToFileURL(path.resolve("dist", file)).href)
const sample = JSON.parse(await fs.readFile("examples/sample.json", "utf8"))

async function temp(t: test.TestContext) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "canvas-test-"))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  return directory
}

test("creates, reads and updates a canvas in place", async (t) => {
  const { createTools } = await load("index.js")
  const opened: string[] = []
  const tools = Object.fromEntries(
    createTools({ directory: await temp(t), open: (canvas: { id: string }) => void opened.push(canvas.id) }).map(
      (tool: { name: string; run: (input: unknown) => Promise<any> }) => [tool.name, tool.run],
    ),
  )
  const created = await tools.canvas_create({ canvas: { ...sample, title: "</script><b>x" } })
  assert.deepEqual(opened, [created.id])
  const html = await fs.readFile(created.filePath, "utf8")
  assert.ok(!html.includes("</script><b>"))
  const read = await tools.canvas_read({ id: created.id })
  const updated = await tools.canvas_update({ id: created.id, canvas: { ...read.canvas, title: "Next" } })
  assert.equal(updated.filePath, created.filePath)
  assert.equal((await tools.canvas_list({}))[0].title, "Next")
  await assert.rejects(tools.canvas_read({ id: "../secret" }), /Invalid canvas id/)
  await assert.rejects(
    tools.canvas_create({ canvas: { title: "x", blocks: [{ type: "table", columns: ["a"], rows: [[1, 2]] }] } }),
    /Table row 0/,
  )
})

test("serves the tools over MCP", async (t) => {
  const child = spawn(process.execPath, ["dist/cli.js", "mcp"], {
    env: { ...process.env, CANVAS_DIR: await temp(t), CANVAS_OPEN: "none" },
  })
  t.after(() => child.kill())
  const pending = new Map<number, (value: any) => void>()
  readline.createInterface({ input: child.stdout! }).on("line", (line) => {
    const message = JSON.parse(line)
    pending.get(message.id)?.(message.result)
  })
  let next = 0
  const request = (method: string, params: object = {}) =>
    new Promise<any>((resolve) => {
      pending.set(++next, resolve)
      child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id: next, method, params }) + "\n")
    })
  assert.equal((await request("initialize", { protocolVersion: "2025-06-18" })).protocolVersion, "2025-06-18")
  assert.equal((await request("tools/list")).tools.length, 17)
  const created = await request("tools/call", { name: "canvas_create", arguments: { canvas: sample } })
  assert.equal(JSON.parse(created.content[0].text).opened, false)
  assert.equal((await request("tools/call", { name: "canvas_read", arguments: {} })).isError, true)
  const init = await request("initialize", { capabilities: { extensions: {
    "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] },
  } } })
  assert.ok(init.capabilities.resources)
  const uri = (await request("resources/list")).resources[0].uri
  assert.equal((await request("tools/list")).tools[0]._meta.ui.resourceUri, uri)
  const resource = await request("resources/read", { uri })
  assert.match(resource.contents[0].text, /connectCanvas/)
  const shown = await request("tools/call", { name: "canvas_open", arguments: { id: JSON.parse(created.content[0].text).id } })
  assert.equal(shown._meta.canvas.canvas.title, sample.title)
})

test("registers with the OpenCode v1 and v2 plugin shapes", async (t) => {
  process.env.CANVAS_DIR = await temp(t)
  process.env.CANVAS_OPEN = "none"
  const v1 = await (await load("adapter/opencode/v1/index.js")).default()
  const config: any = { skills: { paths: ["./skills"] } }
  await v1.config(config)
  assert.equal(config.skills.paths.length, 2)
  assert.ok(JSON.parse(await v1.tool.canvas_create.execute({ canvas: sample }, {})).id)

  const tools: any[] = []
  const skills: any[] = []
  await (await load("adapter/opencode/v2/index.js")).default.setup({
    tool: { transform: async (edit: any) => edit({ add: (tool: any) => tools.push(tool) }) },
    skill: { transform: async (edit: any) => edit({ get: () => undefined, add: (skill: any) => skills.push(skill) }) },
  })
  assert.equal(tools.length, 17)
  assert.equal(skills[0].id, "canvas")
  assert.ok((await tools[0].execute({ canvas: sample })).metadata.canvas.id)
})

test("replays A2UI, rejects invalid batches and recovers revisions", async t => {
  const { createStore } = await load("index.js")
  const store = createStore(await temp(t))
  const batch = (await fs.readFile("docs/a2ui/build.jsonl", "utf8")).trim().split("\n").map(line => JSON.parse(line))
  const { id } = await store.start("Build", batch.slice(0, 1))
  const submit = () => store.apply(id, 1, "request", batch.slice(1))
  assert.equal((await submit()).revision, 2)
  assert.equal((await submit()).replayed, true)
  await assert.rejects(store.apply(id, 1, "request", batch.slice(1, 2)), /reused/)
  await assert.rejects(store.apply(id, 1, "other", batch.slice(1)), /conflict/)
  const value = (path: string, value: unknown) => ({ version: "1.0", updateDataModel: { surfaceId: "build", path, value } })
  await assert.rejects(store.apply(id, 2, "invalid", [batch[1], value("/summary", 2)]), /Component summary/)
  await assert.rejects(store.apply(id, 2, "invalid", [value("/__proto__/polluted", true)]), /Unsafe/)
  await assert.rejects(store.apply(id, 2, "invalid", [{ version: "1.0", updateComponents: {
    surfaceId: "build", components: [{ id: "root", component: "Column", children: ["root"] }],
  } }]), /Cycle/)
  const current = await store.read(id)
  assert.equal(current.canvas.blocks[0].children[0].text, "42 次失败")
  assert.equal(current.revision, 2)
  const results = await Promise.allSettled(["a", "b"].map(k => store.apply(id, 2, k, [value("/summary", k)])))
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1)
  await store.restore(id, 3, 2)
  assert.deepEqual((await store.history(id)).available, [1, 2, 3, 4])
  assert.deepEqual((await store.read(id)).canvas, current.canvas)
  await assert.rejects(store.update(id, sample), /canvas_apply/)
  await store.apply(id, 4, "close", [{ version: "1.0", deleteSurface: { surfaceId: "build" } }])
  assert.equal((await store.read(id)).surface, null)
})

test("catalog restrictions, forward references and safe binding", async () => {
  const { reduceSurface, snapshot } = await load("index.js")
  const catalogId = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"
  const create = { version: "1.0", createSurface: { surfaceId: "s", catalogId } }
  const update = (c: object) => ({ version: "1.0", updateComponents: { surfaceId: "s", components: [c] } })
  const c = { id: "root", component: "Text", text: { "@path": "/a~1b" } }
  const surface = reduceSurface(null, [create, update(c)])
  assert.match(snapshot("test", surface).blocks[0].text, /等待/)
  const filled = reduceSurface(surface, [{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/a~1b", value: "ok" } }])
  assert.equal(snapshot("test", filled).blocks[0].text, "ok")
  assert.throws(() => reduceSurface(surface, [update({ ...c, "@catalogId": "urn:a2canvas:catalog:1" })]), /Catalog/)
  assert.throws(() => reduceSurface(null, [{ ...create, version: "0.9" }]))
})

test("validates form fields and task transitions against the current snapshot", async t => {
  const api = await load("index.js")
  const directory = await temp(t)
  const store = api.createStore(directory)
  const input = JSON.parse(await fs.readFile("examples/workflow.json", "utf8"))
  const { id } = await store.start(input.title, input.messages)
  const events: unknown[] = []
  const handler = (event: unknown) => { events.push(event) }
  const session = await api.serveCanvas(id, handler, directory, { submit: handler, retry: handler, cancel: handler })
  t.after(() => session.close())
  const post = async (event: object) => (await fetch(session.url + "action", { method: "POST",
    headers: { Origin: new URL(session.url).origin, "Content-Type": "application/json" },
    body: JSON.stringify(event) })).status
  const submit = (values: object) => post({ action: "submit", component: "options", revision: 1, values })
  assert.equal(await submit({scope:"test"}), 400)
  assert.equal(await submit({scope:"../", limit:1}), 400)
  assert.equal(await submit({scope:"src", limit:51}), 400)
  assert.equal(await submit({scope:"src", limit:1.5}), 400)
  assert.equal(await submit({scope:"src", limit:1, extra:true}), 400)
  assert.equal(await submit({scope:"test", limit:2}), 200)
  assert.equal(await submit({limit:2, scope:"test"}), 409)
  await store.apply(id, 1, "begin", [{version:"1.0", updateDataModel:{surfaceId:"project", path:"/job",
    value:{type:"task",title:"Test",state:"running",progress:30,runId:"r1"}}}])
  assert.equal(await submit({scope:"src",limit:3}), 409)
  const event = {component:"job", revision:2, runId:"r1", action:"cancel"}
  assert.equal(await post({...event,runId:"r2"}),400)
  assert.equal(await post({...event,action:"retry"}),400)
  assert.equal(await post(event),200)
  assert.equal(events.length,2)
})

test("suite host confines source jumps and validates preview metadata", async t => {
  const { resolveSource, createSuiteHost, createStore } = await load("index.js")
  const directory = await temp(t)
  const root = path.join(directory, "project")
  await fs.mkdir(root)
  await fs.writeFile(path.join(root,"main.ts"),"line one")
  await fs.writeFile(path.join(directory,"outside.ts"),"outside")
  await fs.symlink(directory, path.join(root,"link"), "junction")
  assert.equal((await resolveSource(root,"main.ts:1")).line,1)
  for (const name of ["../outside.ts:1","main.ts:2","link/outside.ts:1","main.ts:0"])
    await assert.rejects(resolveSource(root,name))
  const canvas = await createStore(directory).create(sample)
  const calls: unknown[] = []
  const suite = createSuiteHost({directory, workspace:root, select: async () => {},
    openPreviewFile: async (...args: unknown[]) => { calls.push(args) }})
  await suite.open({canvas})
  assert.deepEqual(calls,[[canvas.filePath,true]])
  await assert.rejects(suite.open({canvas:{...canvas,filePath:"other.html"}}), /mismatch/)
  await suite.dispose()
  await assert.rejects(suite.open({canvas}),/closed/)
})

test("compares snapshots by stable id and rejects unknown revisions", async t => {
  const api = await load("index.js")
  const directory = await temp(t)
  const store = api.createStore(directory)
  const input = JSON.parse(await fs.readFile("examples/a2canvas.json", "utf8"))
  const {id} = await store.start(input.title,input.messages)
  const update = (path:string,value:unknown) => ({version:"1.0", updateDataModel:{surfaceId:"build",path,value}})
  await store.apply(id,1,"r2",[update("/summary","New"), update("/private","hidden")])
  const result = await store.compare(id,1)
  assert.deepEqual(result.counts,{added:0,removed:0,changed:1})
  assert.match(result.changes[0].path,/intro/)
  assert.ok(!JSON.stringify(result).includes("hidden"))
  assert.equal((await store.compare(id,2,1)).changes[0].before,'"New"')
  await assert.rejects(store.compare(id,0),/Invalid revision/)
  await assert.rejects(store.compare(id,1,3),/Invalid revision/)
  await store.restore(id,2,1)
  assert.deepEqual((await store.compare(id,1,3)).changes,[])
  assert.equal((await store.info(id)).revision,3)
})

test("validates graph references and scopes reruns to failed cases of this run",async t => {
  const api = await load("index.js")
  const directory = await temp(t)
  const invalid = {type:"dependencyGraph",title:"G",nodes:[{id:"a",label:"a"}],edges:[{from:"a",to:"x"}]}
  assert.throws(()=>api.CanvasDocument.parse({title:"G",blocks:[invalid]}),/Unknown endpoint/)
  const cases = ["failed","passed","skipped"].map(status=>({id:status,name:status,suite:"core",status}))
  const block = {type:"testReport",title:"Tests",runId:"run-1",cases}
  const {id} = await api.createStore(directory).start("Tests",[{version:"1.0",createSurface:{
    surfaceId:"s",catalogId:"urn:a2canvas:catalog:1",components:[{id:"root",component:"Block",block}]}}])
  const calls:unknown[]=[]
  const session=await api.serveCanvas(id,()=>{},directory,{rerun:(e:unknown)=>calls.push(e)})
  t.after(()=>session.close())
  const rerun = async (selected:string[],runId="run-1")=>(await fetch(session.url+"action",{method:"POST",
    headers:{"Content-Type":"application/json",Origin:new URL(session.url).origin},
    body:JSON.stringify({revision:1,component:"root",action:"rerun",selected,runId})})).status
  for (const ids of [["passed"],["skipped"],["failed","failed"],["unknown"],[]]) assert.equal(await rerun(ids),400)
  assert.equal(await rerun(["failed"],"old"),400)
  assert.equal(await rerun(["failed"]),200)
  assert.equal(await rerun(["failed"]),409)
  assert.equal(calls.length,1)
})

test("trace validation and mutually exclusive revision-bound decisions", async t => {
  const api=await load("index.js")
  const directory=await temp(t)
  const store=api.createStore(directory)
  const span={id:"a",name:"A",startMs:0,durationMs:12,status:"ok"}
  const check=(spans:object[])=>api.CanvasDocument.parse({title:"Trace",blocks:[{type:"trace",title:"T",runId:"1",spans}]})
  assert.throws(()=>check([span,span]),/Duplicate span/)
  assert.throws(()=>check([{...span,parentId:"missing"}]),/parent span/)
  assert.throws(()=>check([{...span,parentId:"a"}]),/parent span/)
  assert.throws(()=>check([span,{...span,id:"b",parentId:"a",startMs:10}]),/parent span/)
  check([span,{...span,id:"b",parentId:"a",startMs:1,durationMs:5}])
  const block={type:"approval",title:"Config",scope:"Preview only",requestId:"x",state:{"@path":"/state"},diff:"- A\\n+ B"}
  const {id}=await store.start("Review",[{version:"1.0",createSurface:{surfaceId:"s",catalogId:"urn:a2canvas:catalog:1",
    components:[{id:"root",component:"Block",block}],dataModel:{state:"pending"}}}])
  const decisions:string[]=[]
  const live=await api.serveCanvas(id,()=>{},directory,{decision:async(e:{decision:string})=>{decisions.push(e.decision)}})
  t.after(()=>live.close())
  const post=async(decision:string,revision=1,requestId="x")=>(await fetch(live.url+"action",{method:"POST",
    headers:{"Content-Type":"application/json",Origin:new URL(live.url).origin},
    body:JSON.stringify({component:"root",revision,action:"decision",requestId,decision,note:decision})})).status
  assert.equal(await post("approve",1,"other"),400)
  assert.equal(await post("invalid"),400)
  const results=await Promise.all([post("approve"),post("reject")])
  assert.deepEqual(results.sort(),[200,409])
  assert.equal(decisions.length,1)
  await store.apply(id,1,"final",[{version:"1.0",updateDataModel:{surfaceId:"s",path:"/state",value:"approved"}}])
  assert.equal(await post("reject"),409)
  assert.equal(await post("reject",2),400)
  assert.equal(decisions.length,1)
})

test("planning schemas reject bad input and templates return independent copies",async()=>{
  const {CanvasDocument,getTemplate}=await load("index.js")
  for(const {name} of getTemplate()) {
    const doc=getTemplate(name)
    CanvasDocument.parse(doc)
    doc.blocks.length=0
    assert.ok(getTemplate(name).blocks.length)
  }
  const check=(b:object)=>CanvasDocument.parse({title:"demo",blocks:[b]})
  const heatmap=getTemplate("release").blocks[2]
  assert.throws(()=>check({...heatmap,values:[[1]]}),/dimensions/)
  assert.throws(()=>check({type:"jsonTree",title:"data",json:"{"}),/Invalid JSON/)
  assert.throws(()=>check({type:"jsonTree",title:"data",json:"[".repeat(30)+"]".repeat(30)}),/24 levels/)
  const schedule=getTemplate("release").blocks[1]
  schedule.tasks[0].dependsOn=["release"]
  assert.throws(()=>check(schedule),/cyclic/)
  schedule.tasks[0].dependsOn=[]
  schedule.tasks[0].end="2020-01-01"
  assert.throws(()=>check(schedule),/date range/)
})

test("A2UI basic cards, static lists, dividers, bound tabs and invalid references",async()=>{
  const {capabilities,reduceSurface,snapshot}=await load("index.js")
  const catalogId="https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"
  assert.ok(capabilities.catalogs[catalogId].includes("Tabs"))
  const components=[
    {id:"root",component:"Card",child:"list"},
    {id:"list",component:"List",children:["caption","rule","tabs"]},
    {id:"caption",component:"Text",variant:"caption",text:"Example"},
    {id:"rule",component:"Divider"},
    {id:"tabs",component:"Tabs",tabs:[{title:{"@path":"/title"},child:"panel"}]},
    {id:"panel",component:"Text",text:"ok"},
  ]
  const surface=reduceSurface(null,[{version:"1.0",createSurface:{surfaceId:"s",catalogId,components}}])
  const filled=reduceSurface(surface,[{version:"1.0",updateDataModel:{surfaceId:"s",path:"/title",value:"Bound"}}])
  const [caption,rule,tabs]=snapshot("demo",filled).blocks[0].children[0].children
  assert.ok(caption.muted)
  assert.equal(rule.axis,"horizontal")
  assert.deepEqual(tabs.labels,["Bound"])
  assert.equal(tabs.children[0].text,"ok")
  const bad=reduceSurface(filled,[{version:"1.0",updateComponents:{surfaceId:"s",components:[
    {id:"panel",component:"Card",child:"root"}]}}])
  assert.throws(()=>snapshot("demo",bad),/Cycle/)
})
