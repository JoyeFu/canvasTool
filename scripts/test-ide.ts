import fs from "node:fs/promises"
import path from "node:path"
import { spawn } from "node:child_process"
import { build } from "esbuild"

const binary = process.env.VSCODE_EXECUTABLE
if (!binary) throw Error("Set VSCODE_EXECUTABLE to the VS Code application binary")
const suite = path.resolve(process.env.SUITE_CODE_ROOT || "../suite-code")
const entry = path.join(suite, "src/plugin-layer/vscode/platform/webview/openPreviewFile.ts")
await fs.access(entry)
await fs.mkdir("out", { recursive: true })
const root = await fs.mkdtemp(path.resolve("out/ide-"))
const fixture = path.join(root, "fixture")
await fs.mkdir(fixture)
await fs.writeFile(
  path.join(fixture, "package.json"),
  JSON.stringify({
    name: "canvas-smoke",
    version: "0.0.1",
    publisher: "local",
    engines: { vscode: "^1.90.0" },
    main: "./test.cjs",
  }),
)
await build({
  entryPoints: [entry],
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["vscode"],
  outfile: path.join(fixture, "preview.cjs"),
})
await build({
  entryPoints: ["test/ide.ts"],
  platform: "node",
  format: "cjs",
  target: "node18",
  outfile: path.join(fixture, "test.cjs"),
})
const env: NodeJS.ProcessEnv = { ...process.env, CANVAS_REPO: process.cwd() }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(
  binary,
  [
    "--user-data-dir=" + path.join(root, "profile"),
    "--extensions-dir=" + path.join(root, "extensions"),
    "--disable-extensions",
    "--skip-welcome",
    "--skip-release-notes",
    "--disable-telemetry",
    "--new-window",
    "--extensionDevelopmentPath=" + fixture,
    "--extensionTestsPath=" + path.join(fixture, "test.cjs"),
  ],
  { windowsHide: true, env, stdio: "inherit" },
)
const code = await new Promise((resolve, reject) => {
  child.once("error", reject)
  child.once("exit", resolve)
})
const result = JSON.parse(await fs.readFile(path.join(fixture, "result.json"), "utf8"))
console.log(result)
if (code !== 0 || !result.ok) process.exitCode = 1
