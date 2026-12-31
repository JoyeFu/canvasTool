import { renderCanvas } from "./core/render"
import { createStore } from "./core/store"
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
  const resource = { uri: "ui://a2canvas/report.html", name: "A2Canvas", mimeType: "text/html;profile=mcp-app" }
  const visual = new Set(["canvas_create", "canvas_open", "canvas_start", "canvas_apply", "canvas_restore", "canvas_compare"])
  const store = createStore(options.directory)
  let apps = false
  let tools = createTools(options)
  const send = (message: object) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n")

  const handle = async (request: Request) => {
    switch (request.method) {
      case "initialize": {
        const ui = request.params?.capabilities?.extensions?.["io.modelcontextprotocol/ui"]
        apps = Array.isArray(ui?.mimeTypes) && ui.mimeTypes.includes(resource.mimeType)
        if (apps) tools = createTools({ ...options, open: false })
        const requested = request.params?.protocolVersion
        return {
          protocolVersion: versions.includes(requested) ? requested : versions[0],
          capabilities: { tools: {}, ...(apps ? { resources: {} } : {}) },
          serverInfo: { name: "canvas-tool", version: "0.1.0" },
        }
      }
      case "ping":
        return {}
      case "resources/list":
        return apps ? { resources: [resource] } : undefined
      case "resources/read":
        if (!apps || request.params?.uri !== resource.uri) return undefined
        return { contents: [{ uri: resource.uri, mimeType: resource.mimeType,
          text: renderCanvas({ title: "A2Canvas", blocks: [] }, "app") }] }
      case "tools/list":
        return {
          tools: tools.map((tool) => ({
            name: tool.name,
            ...(apps && visual.has(tool.name) ? { _meta: { ui: { resourceUri: resource.uri } } } : {}),
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: { readOnlyHint: tool.readOnly, destructiveHint: false, openWorldHint: false },
          })),
        }
      case "tools/call": {
        const tool = tools.find((item) => item.name === request.params?.name)
        if (!tool) return { content: [{ type: "text", text: `Unknown tool: ${request.params?.name}` }], isError: true }
        return tool.run(request.params?.arguments).then(
          async (result) => {
            if (tool.name === "canvas_compare") {
              const { canvas, ...summary } = result as {canvas:unknown;id:string;to:number}
              return { content: [{type:"text",text:formatResult(summary)}],
                ...(apps && {_meta:{canvas:{id:summary.id,revision:summary.to,canvas}}}) }
            }
            const content = [{ type: "text", text: formatResult(result) }]
            if (!apps || !visual.has(tool.name)) return { content }
            const { id, revision, canvas } = await store.read((result as { id: string }).id)
            return { content, _meta: { canvas: { id, revision, canvas } } }
          },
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
