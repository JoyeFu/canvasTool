import { createTools, formatResult, type CanvasOptions } from "../../core/tools"

/** `tool` hooks keyed by name for suite-code and OpenCode 1.x. A host plugin can merge them into its own map. */
export function createV1Tools(options: CanvasOptions = {}) {
  return Object.fromEntries(
    createTools(options).map((tool) => [
      tool.name,
      {
        description: tool.description,
        args: tool.shape,
        execute: async (args: unknown, context?: { metadata?: (input: { title: string; metadata: object }) => void }) => {
          const result = await tool.run(args)
          if (!tool.name.startsWith("canvas_export_") && result && typeof result === "object" && "filePath" in result) {
            const { title, filePath, id } = result as { title: string; filePath: string; id: string }
            context?.metadata?.({ title, metadata: { canvas: { id, filePath } } })
          }
          return formatResult(result)
        },
      },
    ]),
  )
}
