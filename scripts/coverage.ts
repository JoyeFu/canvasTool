import fs from "node:fs/promises"
import assert from "node:assert/strict"
import { runtime } from "../scripts/runtime"
const { CanvasDocument, renderCanvas } = runtime

const read = async (name: string) =>
  (await fs.readFile("docs/" + name + ".md", "utf8"))
    .split(/\r?\n/)
    .filter((line) => /^\| [A-H]\d\d /.test(line))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim()),
    )
const backlog = await read("A2Canvas-backlog")
const review = await read("coverage")
const catalog = new Map(backlog.map((row) => [row[0], row]))
assert.equal(catalog.size, backlog.length)
assert.equal(new Set(review.map((row) => row[0])).size, review.length)
assert.equal(review.length, catalog.size)
const states = ["已覆盖", "部分覆盖", "未覆盖"]
const environments = ["仓库内", "宿主联调", "平台配套"]
const rows = review.map(([id, phase, scene, name, state, env, detail]) => {
  const original = catalog.get(id)
  assert.ok(original, id)
  assert.deepEqual([phase, scene, name], [original[1], original[2], original[4]])
  assert.ok(states.includes(state) && (state === states[0] ? env === "—" : environments.includes(env)) && detail, id)
  return [id, phase, scene, name, state, env, detail, original[5]]
})
const count = (list: string[][], state: string) => list.filter((r) => r[4] === state).length
const pending = rows.filter((r) => r[4] !== states[0])
const table = (title: string, rows: string[][]) => ({
  type: "table",
  title,
  columns: ["编号", "阶段", "场景", "功能", "现状", "验收环境", "现有行为或缺口", "原验收要点"],
  rows,
})
const groups: [string, string[][]][] = [
  ["待补齐", pending],
  ...environments.map((env): [string, string[][]] => [env, pending.filter((r) => r[5] === env)]),
  ["全部", rows],
]
const canvas = CanvasDocument.parse({
  title: "A2Canvas 能力核对表",
  description: "对照 " + rows.length + " 个功能组的原验收要点，按主要验收环境拆分剩余工作。",
  source: "17 工具版本 · 人工核对快照 · 部分覆盖包含已有代码但仍需验证的项目",
  blocks: [
    {
      type: "stats",
      items: [
        { label: "待补齐", value: pending.length },
        ...states.map((label, i) => ({ label, tone: ["success", "warning", "danger"][i], value: count(rows, label) })),
      ],
    },
    {
      type: "table",
      title: "按首次验收阶段汇总",
      columns: ["阶段", ...states, "待补齐"],
      rows: ["M1", "M2", "M3", "M4"].map((phase) => {
        const list = rows.filter((r) => r[1] === phase)
        return [phase, ...states.map((s) => count(list, s)), list.length - count(list, states[0])]
      }),
    },
    {
      type: "tabs",
      tabs: groups.map(([label, list]) => ({ label: label + " · " + list.length, blocks: [table(label, list)] })),
    },
  ],
})
await fs.mkdir("out", { recursive: true })
await fs.writeFile("out/A2Canvas-coverage.html", renderCanvas(canvas))
console.log(groups.map(([name, list]) => [name, list.length]))
