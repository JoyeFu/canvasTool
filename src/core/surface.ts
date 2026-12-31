import { approval } from "./insights"
import { form, task } from "./actions"
import { z } from "zod"
import { CanvasDocument } from "./schema"

export const basic = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"
export const extension = "urn:a2canvas:catalog:1"
const key = z.string().min(1).max(128).refine(s => !["__proto__", "constructor", "prototype"].includes(s), "Unsafe key")
const pointer = z.string().regex(/^\/(?:[^~]|~[01])*$/)
const binding = z.strictObject({ "@path": pointer })
const common = { id: key, "@catalogId": z.enum([basic, extension]).optional() }
const component = z.discriminatedUnion("component", [
  z.strictObject({ ...common, component: z.literal("Text"), text: z.union([z.string(), binding]), variant:z.enum(["body","caption"]).optional() }),
  z.strictObject({ ...common, component:z.literal("Card"), child:key }),
  z.strictObject({ ...common, component:z.literal("Divider"), axis:z.enum(["horizontal","vertical"]).optional() }),
  z.strictObject({ ...common, component:z.literal("List"), children:z.array(key), direction:z.enum(["horizontal","vertical"]).optional() }),
  z.strictObject({ ...common, component:z.literal("Tabs"), tabs:z.array(z.strictObject({
    title:z.union([z.string(),binding]), child:key,
  })).min(1) }),
  z.strictObject({ ...common, component: z.enum(["Row", "Column"]), children: z.array(key) }),
  z.strictObject({ ...common, component: z.literal("Block"), block: z.record(z.string(), z.json()) }),
])
const target = { surfaceId: key }
const version = z.literal("1.0")
const message = z.union([
  z.strictObject({ version, createSurface: z.strictObject({ ...target, catalogId: z.enum([basic, extension]),
    components: z.array(component).optional(), dataModel: z.json().optional() }) }),
  z.strictObject({ version, updateComponents: z.strictObject({ ...target, components: z.array(component) }) }),
  z.strictObject({ version, updateDataModel: z.strictObject({ ...target, path: pointer.optional(), value: z.json() }) }),
  z.strictObject({ version, deleteSurface: z.strictObject(target) }),
])
export const capabilities = {
  extensionBlocks: ["form", "task", "review", "dependencyGraph", "testReport", "screenshots", "performance", "trace", "approval", "api", "jsonTree", "gantt", "heatmap"],
  version: "1.0", partial: true, catalogs: { [basic]: ["Column", "Row", "Text", "Card", "Divider", "List", "Tabs"], [extension]: ["Block"] },
  messages: ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"],
  maxComponents: 500, maxDepth: 24, maxBytes: 2_000_000, maxMessages: 100,
}
type Component = z.infer<typeof component>
export interface Surface {
  surfaceId: string
  catalogId: string
  components: Record<string, Component>
  data: any
}
export interface Snapshot {
  title: string
  blocks: any[]
}
function parts(path: string) {
  if (path === "/") return []
  const tokens = pointer.parse(path).slice(1).split("/").map(s => key.parse(s.replaceAll("~1", "/").replaceAll("~0", "~")))
  if (tokens.length > capabilities.maxDepth) throw Error("Path too deep")
  return tokens
}
function guard(value: unknown, depth = 0) {
  if (depth > 48) throw Error("JSON nesting limit")
  if (typeof value === "number" && !Number.isFinite(value)) throw Error("Non-finite number")
  if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) {
    if (["__proto__", "prototype", "constructor"].includes(k)) throw Error("Unsafe key")
    guard(v, depth + 1)
  }
}
function write(s: Surface, path: string, value: unknown) {
  const keys = parts(path)
  if (!keys.length) { s.data = value; return }
  let obj = s.data ??= {}
  for (const [i, k] of keys.entries()) {
    if (!obj || typeof obj !== "object") throw Error("Invalid parent at " + path)
    if (Array.isArray(obj) && (!/^(0|[1-9]\d*)$/.test(k) || Number(k) > obj.length)) throw Error("Invalid array index")
    if (i === keys.length - 1) {
      if (value !== null) obj[k] = value
      else if (Array.isArray(obj)) obj.splice(Number(k), 1)
      else delete obj[k]
    } else {
      if (!Object.hasOwn(obj, k)) obj[k] = {}
      obj = obj[k]
    }
  }
}
function put(s: Surface, items: Component[]) {
  const ids = new Set<string>()
  for (const item of items) {
    if (ids.has(item.id)) throw Error("Duplicate component " + item.id)
    ids.add(item.id)
    if ((item["@catalogId"] ?? s.catalogId) !== (item.component === "Block" ? extension : basic))
      throw Error("Catalog mismatch for " + item.id)
    s.components[item.id] = item
  }
  if (Object.keys(s.components).length > capabilities.maxComponents) throw Error("Component limit")
}
export function reduceSurface(previous: Surface | null, input: unknown[]) {
  guard(input)
  if (Buffer.byteLength(JSON.stringify(input)) > capabilities.maxBytes) throw Error("Batch too large")
  const batch = z.array(message).min(1).max(capabilities.maxMessages).parse(input)
  let s = structuredClone(previous)
  for (const m of batch) {
    if ("createSurface" in m) {
      if (s) throw Error("Close the active surface first")
      const c = m.createSurface
      s = { surfaceId: c.surfaceId, catalogId: c.catalogId, data: c.dataModel ?? {}, components: {} }
      put(s, c.components ?? [])
    } else if ("deleteSurface" in m) {
      if (m.deleteSurface.surfaceId === s?.surfaceId) s = null
    } else {
      const u = "updateComponents" in m ? m.updateComponents : m.updateDataModel
      if (!s || s.surfaceId !== u.surfaceId) throw Error("Unknown surface " + u.surfaceId)
      if ("components" in u) put(s, u.components)
      else write(s, u.path ?? "/", u.value)
    }
  }
  if (Buffer.byteLength(JSON.stringify(s)) > capabilities.maxBytes) throw Error("Surface too large")
  return s
}

export const issue = z.strictObject({ id: key, title: z.string(), location: z.string().optional(), suggestion: z.string().optional() })
const review = z.strictObject({ type: z.literal("review"), issues: z.array(issue).max(500) })
export function snapshot(title: string, s: Surface | null): Snapshot {
  if (!s) return { title, blocks: [{ type: "text", text: "界面已关闭" }] }
  const nodes = s.components
  const parent = new Set<string>()
  function refs(c:Component) {
    if ("children" in c) return c.children
    if ("child" in c) return [c.child]
    if ("tabs" in c) return c.tabs.map(t=>t.child)
    return []
  }
  for (const c of Object.values(nodes)) for (const child of refs(c)) {
    if (child === "root" || parent.has(child)) throw Error("Cycle or multiple parents: " + child)
    parent.add(child)
  }
  const visited = new Set<string>()
  let budget = capabilities.maxBytes
  function visit(id: string, depth = 0): any {
    if (visited.has(id) || depth > capabilities.maxDepth) throw Error("Cycle or depth limit: " + id)
    visited.add(id)
    const pending = { id, type: "text", text: "等待数据 · " + id, muted: true }
    if (!Object.hasOwn(nodes, id)) return pending
    const c = nodes[id]
    if (c.component === "Divider") return { id, type:"divider", axis:c.axis ?? "horizontal" }
    if (c.component === "Card") return { id, type:"card", children:[visit(c.child,depth+1)] }
    if ("children" in c) {
      const horizontal = c.component === "Row" || (c.component === "List" && c.direction === "horizontal")
      return { id, type:horizontal ? "row" : "column", children:c.children.map(k=>visit(k,depth+1)) }
    }
    let missing = false
    function resolve(v: any): any {
      if (Array.isArray(v)) return v.map(resolve)
      if (!v || typeof v !== "object") return v
      if (Object.hasOwn(v, "@path")) {
        const path = binding.parse(v)["@path"]
        let data = s!.data
        for (const k of parts(path)) {
          if (!data || typeof data !== "object" || !Object.hasOwn(data, k)) { missing = true; return }
          data = data[k]
        }
        budget -= Buffer.byteLength(JSON.stringify(data))
        if (budget < 0) throw Error("Expanded data limit")
        return data
      }
      return Object.fromEntries(Object.entries(v).map(([k, value]) => [k, resolve(value)]))
    }
    try {
      if ("tabs" in c) {
        const children = refs(c).map(k=>visit(k,depth+1))
        const labels = c.tabs.map(t=>resolve(t.title))
        if (missing) return pending
        return {id,type:"surfaceTabs",labels:z.array(z.string()).parse(labels),children}
      }
      const b = resolve("block" in c ? c.block : { type: "text", text: c.text, ...(c.variant==="caption" && {muted:true}) })
      if (missing) return pending
      if (b?.type === "approval") return { id, ...approval.parse(b) }
      if (b?.type === "form") return { id, ...form.parse(b) }
      if (b?.type === "task") return { id, ...task.parse(b) }
      if (b?.type === "review") {
        const r = review.parse(b)
        if (new Set(r.issues.map(i => i.id)).size !== r.issues.length) throw Error("Duplicate issue id")
        return { id, ...r }
      }
      return { id, ...CanvasDocument.parse({ title, blocks: [b] }).blocks[0] }
    } catch (e) { throw Error("Component " + id + ": " + String(e)) }
  }
  const root = visit("root")
  for (const id of Object.keys(nodes)) if (!parent.has(id) && !visited.has(id)) visit(id)
  for (const id of Object.keys(nodes)) if (!visited.has(id)) throw Error("Cycle: " + id)
  return { title, blocks: [root] }
}
