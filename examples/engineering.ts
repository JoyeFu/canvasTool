import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import ts from "typescript"
import { runtime } from "../scripts/runtime"
const { createStore, serveCanvas } = runtime

const root = fileURLToPath(new URL("../", import.meta.url))
const relative = (file: string) => path.relative(root, file).replaceAll("\\", "/")
const files = ts.sys
  .readDirectory(path.join(root, "src"), [".ts"], undefined, ["**/*"])
  .filter((f) => !f.endsWith(".d.ts"))
const nodes = files.map((file) => ({
  id: relative(file),
  label: path.basename(file),
  location: relative(file) + ":1",
  detail: relative(file),
}))
const ids = new Set(nodes.map((n) => n.id))
const edges: { from: string; to: string; evidence: string }[] = []
for (const file of files) {
  const from = relative(file)
  const source = ts.createSourceFile(file, await fs.readFile(file, "utf8"), ts.ScriptTarget.Latest)
  for (const stmt of source.statements) {
    if (!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt)) continue
    const spec =
      stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier) ? stmt.moduleSpecifier.text : undefined
    if (!spec?.startsWith(".") || (ts.isExportDeclaration(stmt) ? stmt.isTypeOnly : stmt.importClause?.isTypeOnly))
      continue
    const base = relative(path.resolve(path.dirname(file), spec))
    const to = [base, base + ".ts", base + "/index.ts"].find((f) => ids.has(f))
    if (!to || edges.some((e) => e.from === from && e.to === to)) continue
    edges.push({
      from,
      to,
      evidence: from + ":" + (source.getLineAndCharacterOfPosition(stmt.getStart(source)).line + 1),
    })
  }
}
nodes.sort((a, b) => Number(b.id === "src/index.ts") - Number(a.id === "src/index.ts"))
const suite = "test/canvas.test.ts"
async function run(selected?: string[]) {
  const args = ["--import", "tsx", "--test", "--test-reporter=./scripts/case-reporter.ts"]
  if (selected) {
    const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    args.push("--test-name-pattern=^(?:" + selected.map(escape).join("|") + ")$")
  }
  args.push(suite)
  let stdout: string
  try {
    ;({ stdout } = await promisify(execFile)(process.execPath, args, { cwd: root, maxBuffer: 4000000 }))
  } catch (e) {
    if (!(e instanceof Error) || !("code" in e) || e.code !== 1 || !("stdout" in e) || typeof e.stdout !== "string")
      throw e
    stdout = e.stdout
  }
  const results = stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .map((c) => ({
      id: c.name,
      name: c.name,
      suite,
      status: c.status,
      durationMs: c.durationMs,
      ...(c.log && { log: c.log }),
      ...(c.line && { location: suite + ":" + c.line }),
    }))
  if (!results.length || (selected && selected.some((id) => !results.some((c) => c.id === id))))
    throw Error("Missing test results")
  return results
}
const directory = path.join(root, "out/engineering")
const store = createStore(directory)
let cases = await run()
const runId = () => new Date().toISOString()
const block = (id: string, block: object) => ({ id, component: "Block", "@catalogId": "urn:a2canvas:catalog:1", block })
const report = await store.start("A2Canvas · 工程检查", [
  {
    version: "1.0",
    createSurface: {
      surfaceId: "engineering",
      catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
      components: [
        { id: "root", component: "Column", children: ["scope", "tests", "graph"] },
        {
          id: "scope",
          component: "Text",
          text: "核心测试来自 test/canvas.test.ts。箭头从引用方指向被引用模块，范围为 src 内部的静态相对导入与导出，排除纯类型声明。",
        },
        block("tests", {
          type: "testReport",
          title: "核心测试",
          runId: { "@path": "/run" },
          cases: { "@path": "/cases" },
        }),
        block("graph", { type: "dependencyGraph", title: "模块依赖", nodes, edges }),
      ],
      dataModel: { run: runId(), cases },
    },
  },
])
await fs.copyFile(report.filePath, path.join(root, "out/engineering.html"))
console.log({
  nodes: nodes.length,
  edges: edges.length,
  cases: cases.length,
  failed: cases.filter((c) => c.status === "failed").length,
})
if (process.argv.includes("--live")) {
  let busy = false
  const session = await serveCanvas(report.id, () => {}, directory, {
    rerun: async (event) => {
      if (busy || event.action !== "rerun") throw Error("Busy")
      const names = cases.filter((c) => event.selected.includes(c.id) && c.status === "failed").map((c) => c.name)
      if (names.length !== event.selected.length) throw Error("Unknown test")
      busy = true
      try {
        const fresh = await run(names)
        const merged = cases.map((c) => (names.includes(c.id) ? fresh.find((r) => r.id === c.id) : c))
        const next = runId()
        await store.apply(
          report.id,
          event.revision,
          next,
          [
            ["/run", next],
            ["/cases", merged],
          ].map(([path, value]) => ({ version: "1.0", updateDataModel: { surfaceId: "engineering", path, value } })),
        )
        cases = merged
      } finally {
        busy = false
      }
    },
  })
  console.log(session.url)
}
