#!/usr/bin/env node
import { renderCanvas } from "./core/render"
import { createStore } from "./core/store"
import { serveCanvas } from "./core/live"
import fs from "node:fs/promises"
import { serveMcp } from "./mcp"
import { createTools, errorMessage, formatResult } from "./core/tools"

const [command, argument, second] = process.argv.slice(2)
const json = async (file: string) => JSON.parse((await fs.readFile(file, "utf8")).replace(/^\uFEFF/, ""))

async function call(name: string, input: unknown, quiet = false) {
  const tool = createTools(quiet ? { open: false } : {}).find((item) => item.name === name)!
  process.stdout.write(formatResult(await tool.run(input)) + "\n")
}

async function main() {
  switch (command) {
    case undefined:
    case "mcp":
      return serveMcp()
    case "live": {
      const emit = (event: unknown) => console.log(JSON.stringify(event))
      const session = await serveCanvas(argument, emit, undefined, { submit: emit, retry: emit, cancel: emit }, {editable:process.argv.includes("--edit")})
      console.log(session.url)
      if (process.argv.includes("--preview")) console.log(JSON.stringify(await session.preview()))
      return
    }
    case "start":
      return call("canvas_start", await json(argument), second !== "--open")
    case "reviews":
      return call("canvas_reviews",{id:argument})
    case "review":
      return call("canvas_review",await json(argument))
    case "edit":
      return call("canvas_preview_edit", await json(argument))
    case "apply":
      return call("canvas_apply", await json(argument))
    case "restore":
      return call("canvas_restore", await json(argument))
    case "compare": {
      const result = await createStore().compare(argument, Number(second), process.argv[5] ? Number(process.argv[5]) : undefined)
      if (process.argv[6]) await fs.writeFile(process.argv[6], renderCanvas(result.canvas), {flag:"wx"})
      const { canvas, ...summary } = result
      console.log(formatResult(summary))
      return
    }
    case "template":
      return call("canvas_template",{name:argument})
    case "data":
      return call("canvas_export_data",argument?.startsWith("cv_") ? {id:argument} : await json(argument))
    case "pdf":
      return call("canvas_export_pdf",{id:argument})
    case "history":
      return call("canvas_history", { id: argument })
    case "capabilities":
      return call("canvas_capabilities", {})
    case "create":
      return call("canvas_create", { canvas: await json(argument) }, second !== "--open")
    case "read":
      return call("canvas_read", { id: argument })
    case "update":
      return call("canvas_update", { id: argument, canvas: await json(second) })
    case "list":
      return call("canvas_list", {})
    case "open":
      return call("canvas_open", { id: argument })
    default:
      process.stdout.write(
        [
          "canvas-tool live <id> [--preview] [--edit]",
          "canvas-tool reviews <id>  Read discussions and suggestions",
          "canvas-tool review <file.json>  Update a discussion or suggestion",
          "canvas-tool edit <file.json>  Preview A2UI text replacement",
          "canvas-tool capabilities",
          "canvas-tool start <file.json> [--open]",
          "canvas-tool apply <file.json>",
          "canvas-tool compare <id> <from> [to] [new-report.html]",
          "canvas-tool template [name]",
          "canvas-tool pdf <id>",
          "canvas-tool data <id|file.json>",
          "canvas-tool history <id>",
          "canvas-tool restore <file.json>",
          "canvas-tool mcp                          Serve the tools over MCP on stdio",
          "canvas-tool create <file.json> [--open]  Create a canvas",
          "canvas-tool read <id>",
          "canvas-tool update <id> <file.json>",
          "canvas-tool list",
          "canvas-tool open <id>",
          "",
        ].join("\n"),
      )
      if (command !== "help" && command !== "--help") process.exitCode = 1
  }
}

main().catch((error) => {
  process.stderr.write(errorMessage(error) + "\n")
  process.exitCode = 1
})
