import readline from "node:readline"
import { createTools, errorMessage, formatResult, type CanvasOptions } from "./core/tools"

const versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]

interface Request {
  jsonrpc: "2.0"
  id?: string | number
  method: string
  params?: Record<string, any>
}

/** Serves the canvas tools over MCP on stdin and stdout. */
export function serveMcp(options: CanvasOptions = {}) {
  const tools = createTools(options)
  const send = (message: object) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n")

  const handle = async (request: Request) => {
    switch (request.method) {
      case "initialize": {
        const requested = request.params?.protocolVersion
        return {
          protocolVersion: versions.includes(requested) ? requested : versions[0],
          capabilities: { tools: {} },
          serverInfo: { name: "canvas-tool", version: "0.1.0" },
        }
      }
      case "ping":
        return {}
      case "tools/list":
        return {
          tools: tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, openWorldHint: false },
          })),
        }
      case "tools/call": {
        const tool = tools.find((item) => item.name === request.params?.name)
        if (!tool) return { content: [{ type: "text", text: `Unknown tool: ${request.params?.name}` }], isError: true }
        return tool.run(request.params?.arguments).then(
          (result) => ({ content: [{ type: "text", text: formatResult(result) }] }),
          (error) => ({ content: [{ type: "text", text: errorMessage(error) }], isError: true }),
        )
      }
      default:
        return undefined
    }
  }

  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.trim()) return
    const request: Request | undefined = (() => {
      try {
        return JSON.parse(line)
      } catch {
        return undefined
      }
    })()
    if (!request) return send({ id: null, error: { code: -32700, message: "Parse error" } })
    if (request.id === undefined) return
    handle(request).then(
      (result) =>
        send(
          result === undefined
            ? { id: request.id, error: { code: -32601, message: `Method not found: ${request.method}` } }
            : { id: request.id, result },
        ),
      (error) => send({ id: request.id, error: { code: -32603, message: errorMessage(error) } }),
    )
  })
}
