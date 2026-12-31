import { gantt, heatmap, jsonTree, apiView } from "./planning"
import { screenshots, performanceReport, trace } from "./insights"
import { z } from "zod"

const tone = z.enum(["neutral", "info", "success", "warning", "danger"])
const cell = z.union([z.string(), z.number()])

const identifier = z.string().trim().min(1).max(160)
const graph = z.object({
  type: z.literal("dependencyGraph"), title: identifier,
  nodes: z.array(z.object({ id: identifier, label: identifier, location: z.string().optional(), detail: z.string().optional() })).min(1).max(150),
  edges: z.array(z.object({ from: identifier, to: identifier, evidence: z.string().optional() })).max(600),
}).superRefine((b, ctx) => {
  const ids = new Set(b.nodes.map(n => n.id))
  if (ids.size !== b.nodes.length) ctx.addIssue({ code:"custom", message:"Duplicate node id" })
  const pairs = new Set<string>()
  b.edges.forEach(({from,to}, i) => {
    const pair = JSON.stringify([from,to])
    if (!ids.has(from) || !ids.has(to) || pairs.has(pair))
      ctx.addIssue({code:"custom",path:["edges",i],message:"Unknown endpoint or duplicate edge"})
    pairs.add(pair)
  })
})
const report = z.object({
  type:z.literal("testReport"), title: identifier, runId: identifier,
  cases: z.array(z.object({
    id:identifier, name: z.string().min(1), suite:identifier,
    status:z.enum(["passed","failed","skipped"]), durationMs:z.number().nonnegative().optional(),
    log:z.string().max(30000).optional(), location:z.string().optional(),
  })).max(5000),
}).refine(b => new Set(b.cases.map(c => c.id)).size === b.cases.length, "Duplicate case id")

const leaves = [
  gantt, heatmap, jsonTree, apiView, graph, report, screenshots, performanceReport, trace,
  z.object({ type: z.literal("heading"), text: z.string() }),
  z.object({ type: z.literal("text"), text: z.string(), muted: z.boolean().optional() }),
  z.object({ type: z.literal("callout"), title: z.string().optional(), text: z.string(), tone: tone.optional() }),
  z.object({
    type: z.literal("stats"),
    items: z.array(z.object({ value: cell, label: z.string(), tone: tone.optional() })).min(1),
  }),
  z.object({
    type: z.literal("table"),
    title: z.string().optional(),
    columns: z.array(z.string()).min(1),
    exportColumns:z.array(z.string()).min(1).optional(),
    rows: z.array(z.array(cell)),
  }),
  z.object({
    type: z.literal("chart"),
    kind: z.enum(["bar", "line", "area", "scatter", "stacked"]),
    title: z.string(),
    unit: z.string().optional(),
    labels: z.array(z.string()).min(1),
    series: z.array(z.object({ name: z.string(), values: z.array(z.number()) })).min(1),
  }),
  z.object({ type: z.literal("list"), items: z.array(z.string()).min(1), ordered: z.boolean().optional() }),
  z.object({ type: z.literal("code"), text: z.string(), language: z.string().optional() }),
  z.object({ type: z.literal("markdown"), text: z.string().max(100000) }),
  z.object({ type: z.literal("mermaid"), text: z.string().max(20000) }),
  z.object({ type: z.literal("image"), alt: z.string().min(1),
    src: z.string().max(1500000).regex(/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/) }),
  z.object({ type: z.literal("diff"), text: z.string().max(100000) }),
  z.object({ type: z.literal("details"), title: z.string(), text: z.string() }),
  z.object({ type: z.literal("dashboard"), title: z.string(), unit: z.string().optional(),
    records: z.array(z.strictObject({ date: z.iso.date(), category: z.string().min(1), value: z.number() })).max(10000) }),
] as const

const leaf = z.discriminatedUnion("type", leaves)
const leafList = z.array(leaf).min(1)

// oneOf is poorly supported by some model providers, so the advertised schema uses anyOf.
export const toAnyOf = (_: string, value: unknown) => {
  if (value && typeof value === "object" && "oneOf" in value) {
    const { oneOf, ...rest } = value as Record<string, unknown>
    return { ...rest, anyOf: oneOf }
  }
  return value
}

const block = z.discriminatedUnion("type", [
  ...leaves,
  z.object({ type: z.literal("grid"), columns: z.array(leafList).min(1) }),
  z.object({ type: z.literal("tabs"), tabs: z.array(z.object({ label: z.string(), blocks: leafList })).min(1) }),
])

export const CanvasDocument = z
  .object({
    title: z.string().trim().min(1),
    description: z.string().optional(),
    source: z.string().optional(),
    blocks: z.array(block).min(1),
  })
  .superRefine((document, context) => {
    document.blocks
      .flatMap((item) =>
        item.type === "grid" ? item.columns.flat() : item.type === "tabs" ? item.tabs.flatMap((tab) => tab.blocks) : [item],
      )
      .forEach((item) => {
        if (item.type === "table" && item.exportColumns &&
            (new Set(item.columns).size!==item.columns.length ||
             new Set(item.exportColumns).size!==item.exportColumns.length ||
             item.exportColumns.some(name=>!item.columns.includes(name))))
          context.addIssue({code:"custom",message:"Export columns must be unique, unambiguous and present in the table"})
        if (item.type === "table")
          item.rows.forEach((row, index) => {
            if (row.length !== item.columns.length)
              context.addIssue({
                code: "custom",
                message: `Table row ${index} has ${row.length} cells; expected ${item.columns.length}`,
              })
          })
        if (item.type === "chart")
          item.series.forEach((series) => {
            if (series.values.length !== item.labels.length)
              context.addIssue({
                code: "custom",
                message: `Chart "${item.title}" series "${series.name}" has ${series.values.length} values; expected ${item.labels.length}`,
              })
          })
      })
  })

export type CanvasDocument = z.infer<typeof CanvasDocument>
