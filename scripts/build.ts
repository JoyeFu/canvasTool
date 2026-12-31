import { build } from "esbuild"
import fs from "node:fs/promises"
import { build as buildClaude } from "../src/adapter/claude/build"
import { build as buildCodex } from "../src/adapter/codex/build"
import { build as buildOpencode } from "../src/adapter/opencode/build"

const browserScript = async (name: string) => {
  const result = await build({
    entryPoints: ["src/browser/" + name + ".ts"],
    bundle: true,
    write: false,
    format: "iife",
    minify: true,
    platform: "browser",
    target: "es2022",
    legalComments: "inline",
  })
  return JSON.stringify(result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script"))
}
const entries = ["view", "editor", "download", "planning", "insights", "engineering", "app", "technical", "diagram"]
const define: Record<string, string> = {}
for (const name of entries) define[name.toUpperCase() + "_JS"] = await browserScript(name)

const bundle = (entry: string, outfile: string) =>
  build({
    entryPoints: [entry],
    outfile,
    define,
    bundle: true,
    format: "esm",
    platform: "node",
    external: ["playwright-core"],
    target: "node18",
    loader: { ".html": "text", ".md": "text" },
    logLevel: "warning",
  })

await fs.rm("dist", { recursive: true, force: true })
await bundle("src/index.ts", "dist/index.js")
await bundle("src/cli.ts", "dist/cli.js")
await buildOpencode("dist/adapter/opencode", bundle)
await buildCodex("dist/adapter/codex", "dist/cli.js")
await buildClaude("dist/adapter/claude", "dist/cli.js")
