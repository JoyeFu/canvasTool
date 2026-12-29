import { build } from "esbuild"
import fs from "node:fs/promises"
import { build as buildClaude } from "../src/adapter/claude/build.mjs"
import { build as buildCodex } from "../src/adapter/codex/build.mjs"
import { build as buildOpencode } from "../src/adapter/opencode/build.mjs"

const bundle = (entry, outfile) =>
  build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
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
