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
  assert.equal((await request("tools/list")).tools.length, 5)
  const created = await request("tools/call", { name: "canvas_create", arguments: { canvas: sample } })
  assert.equal(JSON.parse(created.content[0].text).opened, false)
  assert.equal((await request("tools/call", { name: "canvas_read", arguments: {} })).isError, true)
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
  assert.equal(tools.length, 5)
  assert.equal(skills[0].id, "canvas")
  assert.ok((await tools[0].execute({ canvas: sample })).metadata.canvas.id)
})
