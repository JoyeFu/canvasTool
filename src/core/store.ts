import { reviewCommand, updateReviews, type Thread } from "./reviews"
import { compareSnapshots } from "./compare"
import { reduceSurface, snapshot, type Surface } from "./surface"
import { createHash, randomBytes } from "node:crypto"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { renderCanvas } from "./render"
import type { CanvasDocument } from "./schema"

export interface CanvasInfo {
  revision: number
  id: string
  title: string
  filePath: string
  url: string
  createdAt: string
  updatedAt: string
}

interface Stored {
  id: string
  createdAt: string
  updatedAt: string
  revision: number
  canvas: CanvasDocument | ReturnType<typeof snapshot>
  surface?: Surface | null
  threads?: Thread[]
  receipts?: Record<string, { hash: string; revision: number }>
}

export function createStore(directory = process.env.CANVAS_DIR || path.join(os.homedir(), ".canvas-tool")) {
  const root = path.resolve(directory)
  const file = (id: string, extension: "json" | "html") => {
    if (!/^cv_[0-9a-f]{12}$/.test(id)) throw new Error(`Invalid canvas id: ${id}`)
    return path.join(root, `${id}.${extension}`)
  }
  const info = (stored: Stored): CanvasInfo => ({
    id: stored.id,
    revision: stored.revision,
    title: stored.canvas.title,
    filePath: file(stored.id, "html"),
    url: pathToFileURL(file(stored.id, "html")).href,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  })
  const load = async (id: string): Promise<Stored> => {
    const target = file(id, "json")
    const raw = await fs.readFile(target, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") throw new Error(`Canvas not found: ${id}`)
      throw error
    })
    return { revision: 1, ...JSON.parse(raw) }
  }
  const historyDir = (id: string) => file(id, "json") + ".history"
  const atomic = async (target: string, data: string) => {
    const tmp = target + "." + randomBytes(8).toString("hex")
    try {
      await fs.writeFile(tmp, data, { flag: "wx" })
      await fs.rename(tmp, target)
    } finally { await fs.rm(tmp, { force: true }) }
  }
  const change = async <T>(id: string, fn: (current: Stored) => Promise<T>) => {
    const lock = file(id, "json") + ".lock"
    await fs.mkdir(root, { recursive: true })
    const handle = await fs.open(lock, "wx").catch((e: NodeJS.ErrnoException) => {
      if (e.code === "EEXIST") throw Error("Canvas busy, retry")
      throw e
    })
    try { return await fn(await load(id)) }
    finally { await handle.close(); await fs.unlink(lock) }
  }
  const save = async (stored: Stored, old?: Stored) => {
    await fs.mkdir(root, { recursive: true })
    const html = file(stored.id, "html")
    if (old) {
      await fs.mkdir(historyDir(old.id), { recursive: true })
      await atomic(path.join(historyDir(old.id), old.revision + ".json"), JSON.stringify({ ...old, receipts: undefined, threads: undefined }))
    }
    await atomic(html, renderCanvas(stored.canvas))
    try { await atomic(file(stored.id, "json"), JSON.stringify(stored)) }
    catch (e) {
      if (old) await atomic(html, renderCanvas(old.canvas))
      else await fs.rm(html, { force: true })
      throw e
    }
    return info(stored)
  }

  return {
    async create(canvas: CanvasDocument) {
      const now = new Date().toISOString()
      return save({ id: `cv_${randomBytes(6).toString("hex")}`, createdAt: now, updatedAt: now, revision: 1, canvas })
    },
    async read(id: string, withCount=false) {
      const stored = await load(id)
      return { ...info(stored), canvas: stored.canvas, surface: stored.surface,
        ...(withCount && {pending:stored.threads?.filter(t=>t.state==="open").length ?? 0}) }
    },
    async update(id: string, canvas: CanvasDocument) {
      return change(id, async old => {
        if ("surface" in old) throw Error("Use canvas_apply for A2UI")
        return save({ ...old, revision: old.revision + 1, updatedAt: new Date().toISOString(), canvas }, old)
      })
    },
    async start(title: string, messages: unknown[]) {
      const surface = reduceSurface(null, messages)
      if (!surface) throw Error("Expected createSurface")
      const now = new Date().toISOString()
      return save({ id: "cv_" + randomBytes(6).toString("hex"), createdAt: now, updatedAt: now,
        revision: 1, surface, canvas: snapshot(title, surface) })
    },
    async apply(id: string, baseRevision: number, requestId: string, messages: unknown[]) {
      return change(id, async old => {
        if (old.surface === undefined) throw Error("Legacy canvas, use canvas_update")
        const hash = createHash("sha256").update(JSON.stringify([baseRevision, messages])).digest("hex")
        const previous = old.receipts?.["req:" + requestId]
        if (previous) {
          if (previous.hash !== hash) throw Error("Request id reused with different input")
          return { ...info(old), revision: previous.revision, replayed: true }
        }
        if (old.revision !== baseRevision) throw Error("Revision conflict, current: " + old.revision)
        const surface = reduceSurface(old.surface, messages)
        const revision = old.revision + 1
        const receipts = { ...old.receipts, ["req:" + requestId]: { hash, revision } }
        return save({ ...old, revision, receipts, surface, canvas: snapshot(old.canvas.title, surface),
          updatedAt: new Date().toISOString() }, old)
      })
    },
    async reviews(id:string) {
      const {revision,threads=[]}=await load(id)
      return {id,revision,threads}
    },
    async review(id:string, input:unknown, actor:"agent"|"editor"="agent") {
      const cmd=reviewCommand.parse(input)
      return change(id,async old=>{
        const next={...old,updatedAt:new Date().toISOString()}
        const result=updateReviews(next,cmd,actor)
        if(next.revision!==old.revision) await save(next,old)
        else await atomic(file(id,"json"),JSON.stringify(next))
        return {id,...result}
      })
    },
    async compare(id: string, from: number, to?: number) {
      const current = await load(id)
      const readRevision = async (n: number): Promise<Stored> => {
        if (!Number.isSafeInteger(n) || n < 1 || n > current.revision) throw Error("Invalid revision")
        if (n === current.revision) return current
        return JSON.parse(await fs.readFile(path.join(historyDir(id), n + ".json"), "utf8"))
      }
      const target = to ?? current.revision
      const [a,b] = await Promise.all([readRevision(from),readRevision(target)])
      return { id, ...compareSnapshots(a.canvas,b.canvas,from,target) }
    },
    async history(id: string) {
      const current = await load(id)
      return { revision: current.revision, available: Array.from({ length: current.revision }, (_, i) => i + 1) }
    },
    async restore(id: string, baseRevision: number, revision: number) {
      return change(id, async old => {
        if (old.revision !== baseRevision) throw Error("Revision conflict, current: " + old.revision)
        if (!Number.isSafeInteger(revision) || revision < 1 || revision >= old.revision) throw Error("Invalid revision")
        const prior: Stored = JSON.parse(await fs.readFile(path.join(historyDir(id), revision + ".json"), "utf8"))
        return save({ ...old, canvas: prior.canvas, surface: prior.surface, revision: old.revision + 1,
          updatedAt: new Date().toISOString() }, old)
      })
    },
    async info(id: string) {
      return info(await load(id))
    },
    async list() {
      const names = await fs.readdir(root).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return []
        throw error
      })
      const items = await Promise.all(
        names.filter((name) => /^cv_[0-9a-f]{12}\.json$/.test(name)).map(async (name) => info(await load(name.slice(0, -5)))),
      )
      return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },
  }
}
