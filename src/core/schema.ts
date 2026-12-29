import { z } from "zod"

const tone = z.enum(["neutral", "info", "success", "warning", "danger"])
const cell = z.union([z.string(), z.number()])

const leaves = [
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
    rows: z.array(z.array(cell)),
  }),
  z.object({
    type: z.literal("chart"),
    kind: z.enum(["bar", "line"]),
    title: z.string(),
    unit: z.string().optional(),
    labels: z.array(z.string()).min(1),
    series: z.array(z.object({ name: z.string(), values: z.array(z.number()) })).min(1),
  }),
  z.object({ type: z.literal("list"), items: z.array(z.string()).min(1), ordered: z.boolean().optional() }),
  z.object({ type: z.literal("code"), text: z.string() }),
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
