import type { HostSnapshot } from "./types"
import { App } from "@modelcontextprotocol/ext-apps/app-with-deps"
window.connectCanvas = (display, status) => {
  const app = new App({ name: "A2Canvas", version: "0.1.0" })
  app.ontoolresult = (result) => {
    const snapshot = result._meta?.canvas as HostSnapshot | undefined
    if (!snapshot) {
      status.textContent = "未收到画布快照"
      return
    }
    display(
      snapshot,
      app.getHostCapabilities()?.updateModelContext
        ? async (selection) => {
            await app.updateModelContext({
              content: [{ type: "text", text: JSON.stringify({ id: snapshot.id, ...selection }) }],
            })
          }
        : null,
    )
  }
  app.connect().catch(() => {
    status.textContent = "无法连接宿主"
  })
}
