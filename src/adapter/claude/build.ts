import fs from "node:fs/promises"

const here = "src/adapter/claude"

export async function build(out: string, server: string) {
  const plugin = `${out}/plugin`
  await fs.cp(`${here}/plugin.json`, `${plugin}/.claude-plugin/plugin.json`)
  await fs.cp("skills", `${plugin}/skills`, { recursive: true })
  await fs.copyFile(server, `${plugin}/server.mjs`)
  await fs.cp(`${here}/marketplace.json`, `${out}/.claude-plugin/marketplace.json`)
}
