import type { CanvasAction } from "../src/core/actions"
type Job = {
  type: "task"
  title: string
  state: "running" | "failed" | "completed" | "cancelled"
  progress: number
  runId: string
  detail?: string
}
type Options = { scope: string; limit: number; blank: boolean; note: string }
type Rows = [string, number][]
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { runtime } from "../scripts/runtime"
const { createStore, serveCanvas } = runtime

const root = fileURLToPath(new URL("../", import.meta.url))
const input = JSON.parse(await fs.readFile(new URL("workflow.json", import.meta.url), "utf8"))
async function files(dir: string): Promise<string[]> {
  const result = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const location = path.join(dir, entry.name)
    if (entry.isDirectory()) result.push(...(await files(location)))
    if (entry.isFile() && /\.(ts|html)$/.test(entry.name)) result.push(location)
  }
  return result
}

export async function workflow(directory: string, interval = 1000) {
  const store = createStore(directory)
  const { id } = await store.start(input.title, input.messages)
  let job: Job | undefined,
    options: Options | undefined,
    closed = false
  let tail = Promise.resolve()
  function serialize<T>(fn: () => Promise<T>) {
    const next = tail.then(fn)
    tail = next.then(
      () => {},
      () => {},
    )
    return next
  }
  async function commit(revision: number, next: Job, rows?: Rows) {
    const messages = Object.entries({ job: next, ...(rows && { rows }) }).map(([key, value]) => ({
      version: "1.0",
      updateDataModel: { surfaceId: "project", path: "/" + key, value },
    }))
    await store.apply(id, revision, randomUUID(), messages)
    job = next
  }
  async function update(runId: string, changes: Partial<Job>, rows?: Rows) {
    return serialize(async () => {
      if (closed || job?.runId !== runId || job.state !== "running") return false
      const current = await store.read(id)
      if (current.surface?.data.job.runId !== runId || current.surface.data.job.state !== "running") return false
      await commit(current.revision, { ...job, ...changes }, rows)
      return true
    })
  }
  async function run(runId: string, values: Options) {
    try {
      const list = await files(path.join(root, values.scope))
      const rows: Rows = []
      for (const file of list) {
        await delay(interval)
        if (closed || job?.runId !== runId || job.state !== "running") return
        const lines = (await fs.readFile(file, "utf8")).split(/\r?\n/)
        if (lines.at(-1) === "") lines.pop()
        rows.push([path.relative(root, file), values.blank ? lines.length : lines.filter((s) => s.trim()).length])
        rows.sort((a, b) => b[1] - a[1])
        const progress = Math.floor((rows.length / list.length) * 100)
        if (
          !(await update(
            runId,
            { progress, detail: rows.length + " / " + list.length + " 个文件" },
            rows.slice(0, values.limit),
          ))
        )
          return
      }
      await update(runId, { state: "completed", progress: 100, detail: "已检查 " + list.length + " 个文件" })
    } catch {
      await update(runId, { state: "failed", detail: "读取失败，请检查目录后重试" })
    }
  }
  const handle = (event: CanvasAction) =>
    serialize(async () => {
      if (closed) throw Error("Closed")
      if (event.action === "cancel") {
        if (job?.runId !== event.runId || job.state !== "running") throw Error("Stale cancel")
        return commit(event.revision, { ...job, state: "cancelled", detail: "已停止读取文件" })
      }
      if (job?.state === "running" || (event.action === "retry" && job?.runId !== event.runId))
        throw Error("Invalid state")
      const values = event.action === "submit" ? event.values : options
      if (
        !values ||
        typeof values.scope !== "string" ||
        typeof values.limit !== "number" ||
        !["src", "test"].includes(values.scope) ||
        !Number.isInteger(values.limit)
      )
        throw Error("Invalid scope or count")
      const runId = randomUUID().slice(0, 8)
      const config = {
        scope: values.scope,
        limit: values.limit,
        note: String(values.note || ""),
        blank: !!values.blank,
      }
      await commit(
        event.revision,
        { type: "task", title: config.note || config.scope, runId, state: "running", progress: 0 },
        [],
      )
      options = config
      void run(runId, config).catch(console.error)
    })
  const session = await serveCanvas(id, (selection) => console.log(selection), directory, {
    submit: handle,
    retry: handle,
    cancel: handle,
  })
  return {
    id,
    url: session.url,
    close() {
      closed = true
      session.close()
    },
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const demo = await workflow(path.join(root, "out", "workflows"))
  console.log(demo.url)
}
