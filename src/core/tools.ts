import { z } from "zod"
import { openInBrowser } from "./open"
import { CanvasDocument, toAnyOf } from "./schema"
import { createStore, type CanvasInfo } from "./store"

export interface CanvasTool {
  name: string
  description: string
  shape: z.ZodRawShape
  inputSchema: Record<string, unknown>
  readOnly: boolean
  run: (input: unknown) => Promise<unknown>
}

export interface CanvasOptions {
  directory?: string
  /** Shows a canvas to the user. Hosts that draw it themselves pass their own. `false` never opens one. */
  open?: false | ((canvas: CanvasInfo) => Promise<void> | void)
}

const id = z.string().describe("Canvas id returned by canvas_create, such as cv_0123456789ab")

export function createTools(options: CanvasOptions = {}): CanvasTool[] {
  const store = createStore(options.directory)
  const open =
    options.open ?? (process.env.CANVAS_OPEN === "none" ? false : (canvas: CanvasInfo) => openInBrowser(canvas.filePath))
  const show = async (canvas: CanvasInfo) =>
    open ? Promise.resolve(open(canvas)).then(() => true, () => false) : false

  const define = <S extends z.ZodRawShape>(
    name: string,
    description: string,
    shape: S,
    readOnly: boolean,
    execute: (input: z.infer<z.ZodObject<S>>) => Promise<unknown>,
  ): CanvasTool => {
    const schema = z.object(shape)
    const { $schema: _, ...inputSchema } = JSON.parse(JSON.stringify(z.toJSONSchema(schema, { io: "input" }), toAnyOf))
    return {
      name,
      description,
      shape,
      inputSchema,
      readOnly,
      run: async (input) => {
        const parsed = schema.safeParse(input ?? {})
        if (!parsed.success) throw new Error(`Invalid ${name} input:\n${z.prettifyError(parsed.error)}`)
        return execute(parsed.data)
      },
    }
  }

  return [
    define(
      "canvas_create",
      "Create an interactive canvas (report, dashboard, comparison) from structured blocks and open it for the user. Returns its id and file path. Load the canvas skill first for the block format.",
      { canvas: CanvasDocument.describe("Canvas document: title and blocks") },
      false,
      async (input) => {
        const canvas = await store.create(input.canvas)
        return { ...canvas, opened: await show(canvas) }
      },
    ),
    define("canvas_read", "Read a canvas's metadata and document so it can be inspected or updated.", { id }, true, (input) =>
      store.read(input.id),
    ),
    define(
      "canvas_update",
      "Replace a canvas's document. The id and file path stay the same.",
      { id, canvas: CanvasDocument.describe("The whole new canvas document") },
      false,
      (input) => store.update(input.id, input.canvas),
    ),
    define("canvas_list", "List saved canvases, most recently updated first.", {}, true, () => store.list()),
    define(
      "canvas_open",
      "Open a saved canvas for the user again. opened is false when this host has automatic opening turned off.",
      { id },
      false,
      async (input) => {
        const canvas = await store.info(input.id)
        return { ...canvas, opened: await show(canvas) }
      },
    ),
  ]
}

export function formatResult(result: unknown) {
  return JSON.stringify(result, null, 2)
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
