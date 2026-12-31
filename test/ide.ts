import * as vscode from "vscode"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import { pathToFileURL } from "node:url"
import * as assert from "node:assert/strict"
const { openPreviewFile } = require("./preview.cjs")

export function activate() {}

export const run = async () => {
  const root = process.env.CANVAS_REPO!
  const result: Record<string, unknown> & { requests: unknown[][] } = {
    ok: false,
    vscode: vscode.version,
    requests: [],
  }
  let host
  const requests = require("node:diagnostics_channel").channel("http.server.request.start")
  let stateRequests = 0
  const track = ({ request }: { request: { url: string; method: string } }) => {
    if (result.requests.length < 6)
      result.requests.push([
        request.method,
        request.url.length,
        request.url.endsWith("/"),
        request.url.endsWith("/state"),
      ])
    if (request.url.endsWith("/state")) stateRequests++
  }
  requests.subscribe(track)
  const wait = require("node:timers/promises").setTimeout
  try {
    const api: typeof import("../src/index") = await import(pathToFileURL(path.join(root, "dist/index.js")).href)
    const directory = path.join(__dirname, "store")
    const graph = {
      type: "dependencyGraph",
      title: "IDE smoke",
      nodes: [{ id: "entry", label: "Entry", location: "src/index.ts:2" }],
      edges: [],
    }
    const messages = [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "test",
          catalogId: "urn:a2canvas:catalog:1",
          components: [{ id: "root", component: "Block", block: graph }],
        },
      },
    ]
    const canvas = await api.createStore(directory).start("IDE smoke", messages)
    const common = { directory, workspace: root, openPreviewFile, select: async () => {} }
    host = api.createSuiteHost(common)
    await host.open({ canvas })
    await wait(1800)
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab
    result.preview = tab?.label
    result.editorType = tab?.input?.constructor?.name
    assert.ok(tab)
    assert.equal(tab.label, path.basename(canvas.filePath))
    assert.notEqual(
      vscode.window.activeTextEditor?.document.uri.fsPath,
      vscode.Uri.file(canvas.filePath).fsPath,
      "Preview fell back to text",
    )
    await host.dispose()
    let url = ""
    host = api.createSuiteHost({
      ...common,
      openLive: async (u) => {
        url = u
        await api.integratedBrowser(vscode.commands)(u)
      },
      openSource: async (file, line) => {
        const doc = await vscode.workspace.openTextDocument(file)
        await vscode.window.showTextDocument(doc, { selection: new vscode.Range(line - 1, 0, line - 1, 0) })
      },
    })
    await host.open({ canvas })
    result.live = vscode.window.tabGroups.activeTabGroup.activeTab?.label !== result.preview
    assert.ok(result.live)
    for (let n = 0; n < 60 && !stateRequests; n++) await wait(200)
    result.liveStateRequests = stateRequests
    const response = await fetch(url + "action", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: new URL(url).origin },
      body: JSON.stringify({ action: "source", component: "root", issueId: "entry", revision: 1 }),
    })
    assert.equal(response.status, 200)
    const editor = vscode.window.activeTextEditor
    assert.equal(editor?.document.uri.fsPath, vscode.Uri.file(path.join(root, "src/index.ts")).fsPath)
    result.line = editor!.selection.active.line + 1
    assert.equal(result.line, 2)
    assert.ok(stateRequests, "Expected actual live-page polling")
    result.ok = true
  } catch (e) {
    result.error = String(e instanceof Error ? e.stack || e : e)
    throw e
  } finally {
    requests.unsubscribe(track)
    await host?.dispose()
    await fs.writeFile(path.join(__dirname, "result.json"), JSON.stringify(result))
  }
}
