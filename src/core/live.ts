import { editInput, previewEdit } from "./edit"
import { actionInput, validateAction, findComponent, type CanvasAction } from "./actions"
import { createServer } from "node:http"
import { randomBytes } from "node:crypto"
import { z } from "zod"
import { createStore } from "./store"
import { renderCanvas } from "./render"

const action = z.strictObject({
  component: z.string(), revision: z.number().int(), selected: z.array(z.string()).min(1).max(500),
})
export interface Selection {
  id: string
  revision: number
  component: string
  selected: string[]
}

/** One random loopback URL per canvas. Never embedded in the saved HTML. */
export async function serveCanvas(id: string, onSelect: (event: Selection) => void | Promise<void>, directory?: string,
  handlers: Partial<Record<CanvasAction["action"], (event: CanvasAction) => void | Promise<void>>> = {},
  options: {editable?:boolean} = {}) {
  const store = createStore(directory)
  if (options.editable && !(await store.read(id)).surface) throw Error("Editing requires an active A2UI surface")
  await store.info(id)
  const drafts = new Map<string,ReturnType<typeof previewEdit>["apply"]>()
  let undoRevision = 0
  let redo = false
  const prefix = "/" + randomBytes(32).toString("hex") + "/"
  let origin = ""
  const previews = new Map<string, { expires: number; html: string }>()
  const submitted = new Set<string>()
  let submittedRevision = 0
  const server = createServer(async (req, res) => {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" })
      res.end(JSON.stringify(data))
    }
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("X-Frame-Options", "DENY")
    res.setHeader("X-Content-Type-Options", "nosniff")
    if ("http://" + req.headers.host !== origin) return send(404, null)
    const preview = previews.get(req.url || "")
    if (preview && preview.expires > Date.now() && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
      return res.end(preview.html)
    }
    if (!req.url?.startsWith(prefix)) return send(404, null)
    const route = req.url.slice(prefix.length)
    try {
      if (options.editable && req.method==="GET" && route==="reviews") return send(200,await store.reviews(id))
      if (req.method === "GET" && (route === "" || route === "state")) {
        const { revision, canvas, pending } = await store.read(id,options.editable)
        if (route === "state") {
          if (pending!==undefined) res.setHeader("X-Canvas-Pending",String(pending))
          if (req.headers["if-none-match"] === '"' + revision + '"') { res.writeHead(304); return res.end() }
          return send(200, { revision, canvas })
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
        return res.end(renderCanvas(canvas, revision, Object.keys(handlers).concat(options.editable ? ["edit"] : [])))
      }
      if ((route !== "select" && route !== "action" && !(options.editable && (route==="edit" || route==="reviews"))) || req.method !== "POST" || req.headers.origin !== origin ||
          req.headers["content-type"] !== "application/json") return send(403, null)
      let body = ""
      req.setEncoding("utf8")
      for await (const chunk of req) {
        body += chunk
        if (body.length > (route==="edit" || route==="reviews" ? 500000:100000)) return send(413, null)
      }
      const raw = JSON.parse(body)
      if(route==="reviews") {
        try {
          const result=await store.review(id,raw,"editor")
          if(raw.action==="accept") { undoRevision=result.revision; redo=false }
          return send(200,result)
        } catch(error) {
          if (/conflict|Canvas busy/.test(String(error))) return send(409,null)
          return send(400,{shared:String(error)==="Error: Shared binding"})
        }
      }
      const current = await store.read(id)
      if (current.revision !== raw?.revision || current.revision < submittedRevision) return send(409, null)
      if (current.revision > submittedRevision) {
        submitted.clear()
        submittedRevision = current.revision
      }
      if (route==="edit") {
        try {
          if (raw.undo===true || raw.redo===true) {
            if (undoRevision!==current.revision || redo!==(raw.redo===true)) return send(409,null)
            const saved=await store.restore(id,current.revision,current.revision-1)
            undoRevision=saved.revision
            redo=!redo
            return send(200,{revision:saved.revision,redo})
          }
          if (typeof raw.token==="string") {
            const draft=drafts.get(raw.token)
            if (!draft || draft.baseRevision!==current.revision) return send(409,null)
            drafts.delete(raw.token)
            const saved=await store.apply(id,draft.baseRevision,draft.requestId,draft.messages)
            undoRevision=saved.revision
            redo=false
            return send(200,{revision:saved.revision})
          }
          const {apply,...preview}=previewEdit(current,editInput.parse(raw))
          if (drafts.size>=16) drafts.delete(drafts.keys().next().value!)
          drafts.set(apply.requestId,apply)
          return send(200,{...preview,token:apply.requestId})
        } catch (error) {
          const message=String(error)
          if (/Revision conflict|Canvas busy/.test(message)) return send(409,null)
          return send(400,{shared:message==="Error: Shared binding"})
        }
      }
      if (route === "action") {
        const event = validateAction(current.canvas, actionInput.parse(raw))
        const handler = handlers[event.action]
        if (!handler) return send(403, null)
        const key = event.action === "decision" ? JSON.stringify(["decision",event.revision,event.component,event.requestId])
          : "action:" + JSON.stringify(event)
        if (submitted.has(key)) return send(409, null)
        submitted.add(key)
        try { await handler({ id, ...event }) }
        catch { submitted.delete(key); return send(500, null) }
        if (event.action === "source") submitted.delete(key)
        return send(200, { accepted: true })
      }
      const input = action.parse(raw)
      const block = findComponent(current.canvas.blocks, input.component)
      if (block?.type !== "review" || new Set(input.selected).size !== input.selected.length ||
        input.selected.some(k => !block.issues.some((item: { id: string }) => item.id === k))) return send(400, null)
      const key = JSON.stringify([input.revision, input.component, [...input.selected].sort()])
      if (submitted.has(key)) return send(409, null)
      submitted.add(key)
      try { await onSelect({ id, ...input }) }
      catch { submitted.delete(key); return send(500, null) }
      send(200, { accepted: true })
    } catch { send(400, null) }
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  const address = server.address()
  if (!address || typeof address === "string") throw Error("No loopback address")
  origin = "http://127.0.0.1:" + address.port
  return {
    url: origin + prefix,
    async preview(ttlMs = 900000) {
      if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0 || ttlMs > 86400000) throw Error("Invalid preview duration")
      const { canvas, revision } = await store.read(id)
      const route = "/preview/" + randomBytes(32).toString("hex")
      const expires = Date.now() + ttlMs
      previews.set(route, { expires, html: renderCanvas(canvas) })
      const timer = setTimeout(() => previews.delete(route), ttlMs)
      timer.unref()
      return { url: origin + route, expires, revision, revoke: () => { clearTimeout(timer); previews.delete(route) } }
    },
    close: () => { previews.clear(); server.close(); server.closeAllConnections() },
  }
}
