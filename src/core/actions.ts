import { z } from "zod"
import type { Snapshot } from "./surface"

const label = z.string().trim().min(1).max(160)
const name = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/).refine(k => !["prototype","constructor"].includes(k))
const base = { name, label, required: z.boolean().optional() }
const field = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.literal("text"), maxLength: z.number().int().positive().max(2000).default(256) }),
  z.strictObject({ ...base, kind: z.literal("select"), options: z.array(label).min(1).max(100) }),
  z.strictObject({ ...base, kind: z.literal("checkbox") }),
  z.strictObject({ ...base, kind: z.literal("number"), integer: z.boolean().optional(), min: z.number().optional(), max: z.number().optional() })
    .refine(f => f.min === undefined || f.max === undefined || f.min <= f.max, "Invalid bounds"),
])
export const form = z.strictObject({
  type: z.literal("form"), title: label, fields: z.array(field).min(1).max(24),
}).refine(b => new Set(b.fields.map(f => f.name)).size === b.fields.length, "Duplicate field name")

export const task = z.strictObject({
  type: z.literal("task"), title: label, runId: label,
  state: z.enum(["queued", "running", "cancelled", "failed", "completed"]),
  progress: z.number().min(0).max(100), detail: z.string().max(2000).optional(),
})

const target = { component: z.string().min(1).max(128), revision: z.number().int().positive() }
export const actionInput = z.discriminatedUnion("action", [
  z.strictObject({ ...target, action:z.literal("decision"), requestId:label, decision:z.enum(["approve","reject"]), note:z.string().trim().max(500) }),
  z.strictObject({ ...target, action: z.literal("submit"), values: z.record(name, z.union([z.string(), z.boolean(), z.number()])) }),
  z.strictObject({ ...target, action: z.enum(["cancel", "retry"]), runId: label }),
  z.strictObject({ ...target, action:z.literal("rerun"), runId:label, selected:z.array(label).min(1).max(500) }),
  z.strictObject({ ...target, action: z.literal("source"), issueId: z.string().min(1).max(128) }),
])
export type CanvasAction = z.infer<typeof actionInput> & { id: string }
export function findComponent(blocks: Snapshot["blocks"], id: string): any {
  for (const b of blocks) {
    if (b.id === id) return b
    if (b.children) {
      const match = findComponent(b.children, id)
      if (match) return match
    }
  }
}

export function sourceLocation(block: any, id: string): string | undefined {
  const items = block?.type === "review" ? block.issues : block?.type === "dependencyGraph" ? block.nodes :
    block?.type === "testReport" ? block.cases : []
  return items.find((item: {id:string}) => item.id === id)?.location
}

export function validateAction(canvas: Snapshot, input: z.infer<typeof actionInput>) {
  const b = findComponent(canvas.blocks, input.component)
  if (!b) throw Error("Unknown component")
  const { id: _componentId, ...definition } = b
  if (input.action === "decision") {
    if (b.type !== "approval" || b.state !== "pending" || input.requestId !== b.requestId) throw Error("Stale approval")
    return input
  }
  if (input.action === "source") {
    if (!sourceLocation(b, input.issueId))
      throw Error("Unknown source")
    return input
  }
  if (input.action === "rerun") {
    if (b.type !== "testReport" || input.runId !== b.runId) throw Error("Unknown test run")
    const failed = new Set(b.cases.filter((c: {status:string}) => c.status === "failed").map((c: {id:string}) => c.id))
    if (new Set(input.selected).size !== input.selected.length || input.selected.some(id => !failed.has(id)))
      throw Error("Select failed cases only")
    return { ...input, selected: [...input.selected].sort() }
  }
  if (input.action === "submit") {
    const { fields } = form.parse(definition)
    const shape: Record<string, z.ZodType> = {}
    for (const f of fields) {
      let rule: z.ZodType
      switch (f.kind) {
        case "checkbox": rule = f.required ? z.literal(true) : z.boolean(); break
        case "select": rule = z.enum(f.options); break
        case "text": rule = z.string().trim().min(1).max(f.maxLength); break
        case "number": rule = (f.integer ? z.number().int() : z.number()).min(f.min ?? -Number.MAX_VALUE).max(f.max ?? Number.MAX_VALUE); break
      }
      shape[f.name] = f.required ? rule : rule.optional()
    }
    return { ...input, values: z.strictObject(shape).parse(input.values) as typeof input.values }
  }
  const current = task.parse(definition)
  const allowed = input.action === "cancel" ? ["queued", "running"] : ["failed", "cancelled"]
  if (current.runId !== input.runId || !allowed.includes(current.state)) throw Error("Invalid task transition")
  return input
}
