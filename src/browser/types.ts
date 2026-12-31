import type { CanvasDocument } from "../core/schema"
import type { Snapshot } from "../core/surface"
import type { Dataset } from "../core/dataset"
import type { z } from "zod"
import type { approval } from "../core/insights"
import type { task, form } from "../core/actions"
import type { issue } from "../core/surface"

export type Block = (
  | CanvasDocument["blocks"][number]
  | z.infer<typeof approval>
  | { type: "divider"; axis: string }
) & { id?: string }
export type Part<K extends string> = Extract<Block, { type: K }>
export type Form = z.infer<typeof form> & { id: string }
export type Task = z.infer<typeof task> & { id: string }
export type Review = { id: string; type: "review"; issues: z.infer<typeof issue>[] }
export type Component =
  | Form
  | Task
  | Review
  | (Block & { id: string })
  | { type: "row" | "column" | "card"; id: string; children: Component[] }
  | { type: "surfaceTabs"; id: string; labels: string[]; children: Component[] }
export type Child = Node | string | number | false | null | undefined
export type Click = (e: MouseEvent & { currentTarget: HTMLButtonElement }) => void
export type Props = Record<string, string | number | boolean | undefined | Click>
export type El = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Props,
  children?: Child | Child[],
) => HTMLElementTagNameMap[K]
export type Svg = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>,
  children?: Node | string | (Node | string)[],
) => SVGElementTagNameMap[K]
export type EventData = Record<string, unknown>
export type HostSelection = ((event: EventData) => Promise<void>) | null
export type HostSnapshot = {
  id: string
  revision: number
  canvas: Snapshot & { description?: string; source?: string }
}
export type Table = Dataset & { title?: string }
export interface UI {
  el: El
  svg: Svg
  printing: boolean
  chart: (block: Omit<Part<"chart">, "type">) => HTMLElement
  table: (block: Table) => HTMLElement & { update: (value: Table) => void }
  enabled: (action: string) => boolean
  dispatch: (button: HTMLButtonElement, feedback: HTMLElement, event: EventData) => Promise<unknown>
  revision: () => number
}
export type EditorUI = Pick<UI, "el" | "revision">
declare global {
  interface Window {
    __canvasPrint?: boolean
    __canvasReady?: Promise<unknown>
    connectCanvas?: (display: (snapshot: HostSnapshot, select: HostSelection) => void, status: HTMLElement) => void
    technical: { markdown: (text: string) => string; highlight: (text: string, lang: string) => string | null }
    drawDiagram: (host: HTMLElement, text: string) => Promise<void>
    engineering: typeof import("./engineering").engineering
    planning: typeof import("./planning").planning
    insights: typeof import("./insights").insights
    canvasEditor?: typeof import("./editor").canvasEditor
  }
}
