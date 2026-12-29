#!/usr/bin/env node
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
