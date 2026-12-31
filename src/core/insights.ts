import { z } from "zod"

const label = z.string().trim().min(1).max(160)
const time = z.number().nonnegative().max(1e12)
const capture = z.strictObject({
  device: label, build: label,
  src: z.string().max(1500000).regex(/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/),
})
export const screenshots = z.object({
  type: z.literal("screenshots"), title: label,
  images: z.array(capture).min(2).max(12),
}).refine(b => new Set(b.images.map(i => JSON.stringify([i.device,i.build]))).size === b.images.length,
  "Duplicate device and build")

export const performanceReport = z.object({
  type: z.literal("performance"), title: label, unit: label,
  baseline: label, candidate: label,
  samples: z.array(z.strictObject({ label, before:time, after:time })).min(1).max(2000),
})

const span = z.strictObject({
  id:label, parentId:label.optional(), name:label,
  startMs:time, durationMs:time,
  status:z.enum(["ok","error","skipped"]), detail:z.string().max(2000).optional(),
})
export const trace = z.object({
  type:z.literal("trace"), title:label, runId:label,
  spans:z.array(span).min(1).max(1000),
}).superRefine((b,ctx) => {
  const ids = new Map(b.spans.map(s => [s.id,s]))
  if (ids.size !== b.spans.length) ctx.addIssue({code:"custom",message:"Duplicate span id"})
  b.spans.forEach((s,i) => {
    let current = s
    const seen = new Set([s.id])
    while (current.parentId) {
      const parent = ids.get(current.parentId)
      if (!parent || seen.has(parent.id) || seen.size >= 32 ||
          current.startMs < parent.startMs || current.startMs + current.durationMs > parent.startMs + parent.durationMs + 1e-6) {
        ctx.addIssue({code:"custom",path:["spans",i,"parentId"],message:"Missing, cyclic, too deep or out-of-range parent span"})
        break
      }
      seen.add(parent.id)
      current = parent
    }
  })
})

export const approval = z.strictObject({
  type:z.literal("approval"), title:label, requestId:label, scope:label,
  diff:z.string().trim().min(1).max(30000),
  state:z.enum(["pending","approved","rejected"]),
  note:z.string().max(500).optional(),
})
