import { randomBytes } from "node:crypto"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { renderCanvas } from "./render"
import type { CanvasDocument } from "./schema"

export interface CanvasInfo {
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
  canvas: CanvasDocument
}

export function createStore(directory = process.env.CANVAS_DIR || path.join(os.homedir(), ".canvas-tool")) {
  const root = path.resolve(directory)
  const file = (id: string, extension: "json" | "html") => {
    if (!/^cv_[0-9a-f]{12}$/.test(id)) throw new Error(`Invalid canvas id: ${id}`)
    return path.join(root, `${id}.${extension}`)
  }
  const info = (stored: Stored): CanvasInfo => ({
    id: stored.id,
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
    return JSON.parse(raw)
  }
  const save = async (stored: Stored) => {
    await fs.mkdir(root, { recursive: true })
    await fs.writeFile(file(stored.id, "json"), JSON.stringify(stored, null, 2))
    await fs.writeFile(file(stored.id, "html"), renderCanvas(stored.canvas))
    return info(stored)
  }

  return {
    async create(canvas: CanvasDocument) {
      const now = new Date().toISOString()
      return save({ id: `cv_${randomBytes(6).toString("hex")}`, createdAt: now, updatedAt: now, canvas })
    },
    async read(id: string) {
      const stored = await load(id)
      return { ...info(stored), canvas: stored.canvas }
    },
    async update(id: string, canvas: CanvasDocument) {
      const stored = await load(id)
      return save({ ...stored, updatedAt: new Date().toISOString(), canvas })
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
