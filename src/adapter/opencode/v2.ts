import { skill } from "../../core/skill"
import { createTools, formatResult } from "../../core/tools"

interface V2Context {
  tool: { transform: (edit: (editor: { add: (tool: object) => void }) => void) => Promise<unknown> }
  skill: {
    transform: (edit: (editor: { get: (id: string) => unknown; add: (skill: object) => void }) => void) => Promise<unknown>
  }
}

export default {
  id: "canvas-tool",
  async setup(context: V2Context) {
    const tools = createTools()
    await context.tool.transform((editor) => {
      tools.forEach((tool) =>
        editor.add({
          name: tool.name,
          description: tool.description,
          input: tool.inputSchema,
          options: { codemode: false },
          execute: async (input: unknown) => {
            const result = await tool.run(input)
            const canvas =
              !tool.name.startsWith("canvas_export_") && result && typeof result === "object" && "filePath" in result
                ? (result as { id: string; filePath: string })
                : undefined
            return {
              content: formatResult(result),
              ...(canvas ? { metadata: { canvas: { id: canvas.id, filePath: canvas.filePath } } } : {}),
            }
          },
        }),
      )
    })
    await context.skill.transform((editor) => {
      if (editor.get(skill.id)) return
      editor.add({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        path: "skill://canvas/SKILL.md",
        content: skill.content,
      })
    })
  },
}
