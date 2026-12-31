import fs from "node:fs/promises"
import path from "node:path"
import { serveCanvas, type Selection } from "../../core/live"
import { findComponent, sourceLocation, type CanvasAction } from "../../core/actions"
import { createStore } from "../../core/store"

interface SuiteHost {
  workspace: string
  directory?: string
  openPreviewFile: (fsPath: string, htmlPreview?: boolean) => Promise<void>
  openLive?: (url: string) => Promise<void>
  openSource?: (fsPath: string, line: number) => Promise<void>
  select: (event: Selection) => Promise<void>
  decision?: (event: Extract<CanvasAction, {action:"decision"}>) => Promise<void>
  rerun?: (event: CanvasAction) => Promise<void>
  handle?: (event: CanvasAction) => Promise<void>
}

/** Resolve only existing workspace files. The line number is one-based. */
export async function resolveSource(workspace: string, location: string) {
  const match = /^([^:\r\n\0]+):([1-9]\d*)$/.exec(location)
  if (!match || path.isAbsolute(match[1]) || match[1].split(/[\\/]/).includes("..")) throw Error("Invalid source location")
  const root = await fs.realpath(workspace)
  const target = await fs.realpath(path.join(root, match[1]))
  const rel = path.relative(root, target)
  if (path.isAbsolute(rel) || rel === ".." || rel.startsWith(".." + path.sep)) throw Error("Outside workspace")
  const stat = await fs.stat(target)
  if (!stat.isFile() || stat.size > 5000000) throw Error("Expected a small text file")
  const line = Number(match[2])
  const text = await fs.readFile(target, "utf8")
  if (text.includes("\0") || line > text.split(/\r?\n/).length) throw Error("Stale source location")
  return { target, line }
}

/** Use VS Code's URL command for a live session, leaving file previews to suite-code. */
export function integratedBrowser(commands: { executeCommand(command: string, url: string): PromiseLike<unknown> }) {
  return async (address: string) => {
    const url = new URL(address)
    if (url.origin !== "http://127.0.0.1:" + url.port || !/^\/[a-f0-9]{64}\/$/.test(url.pathname)
        || url.username || url.password || url.search || url.hash) throw Error("Invalid live address")
    await commands.executeCommand("workbench.action.browser.open", address)
  }
}

/** Instantiate once per trusted host conversation. Call open only for its own canvas tool results. */
export function createSuiteHost(host: SuiteHost) {
  const store = createStore(host.directory)
  const sessions = new Map<string, Promise<Awaited<ReturnType<typeof serveCanvas>>>>()
  let disposed = false
  async function source(event: CanvasAction) {
    if (event.action !== "source" || !host.openSource || disposed) throw Error("No source handler")
    const current = await store.read(event.id)
    if (current.revision !== event.revision) throw Error("Stale revision")
    const review = findComponent(current.canvas.blocks, event.component)
    const location = sourceLocation(review, event.issueId)
    if (!location) throw Error("No source")
    const { target, line } = await resolveSource(host.workspace, location)
    if (!disposed) await host.openSource(target, line)
  }
  return {
    async open(metadata: { canvas: { id: string; filePath: string } }) {
      if (disposed) throw Error("Session closed")
      const { id, filePath } = metadata.canvas
      const saved = await store.info(id)
      if (saved.filePath !== path.resolve(filePath)) throw Error("Canvas path mismatch")
      if (!host.openLive) return host.openPreviewFile(saved.filePath, true)
      let session = sessions.get(id)
      if (!session) {
        session = serveCanvas(id, host.select, host.directory, {
          ...(host.decision && { decision: async (event: CanvasAction) => {
            if (event.action !== "decision" || disposed) throw Error("Invalid decision")
            await host.decision!(event)
          }}),
          ...(host.rerun && { rerun: host.rerun }),
          ...(host.openSource && { source }),
          ...(host.handle && { submit: host.handle, cancel: host.handle, retry: host.handle }),
        })
        sessions.set(id, session)
      }
      try {
        const live = await session
        if (!disposed) await host.openLive(live.url)
      } catch (e) {
        sessions.delete(id)
        await session.then(s => s.close(), () => {})
        throw e
      }
    },
    async dispose() {
      disposed = true
      await Promise.allSettled([...sessions.values()].map(async p => (await p).close()))
      sessions.clear()
    },
  }
}
