import { readFile } from "node:fs/promises"
import { runtime } from "../scripts/runtime"
const { createStore, serveCanvas } = runtime

const store = createStore()
let id = process.argv[2]
if (!id) {
  const sample = JSON.parse(await readFile(new URL("./edit.json", import.meta.url), "utf8"))
  const report = await store.start(sample.title, sample.messages)
  id = report.id
  await store.review(id, {
    action: "comment",
    revision: 1,
    component: "scope",
    original: "观察 24 小时",
    message: "观察期内要看哪些指标？请补充扩大范围的条件。",
  })
  await store.review(id, {
    action: "suggest",
    revision: 1,
    component: "summary",
    original: "所有用户",
    replacement: "首批 10% 的用户",
    message: "摘要与下方发布范围不一致，建议明确首批覆盖比例。",
  })
}
const session = await serveCanvas(id, () => {}, undefined, {}, { editable: true })
console.log(session.url)
console.log("Resume with npx tsx examples/review.ts " + id)
process.on("SIGINT", () => session.close())
