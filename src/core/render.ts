import type { CanvasDocument } from "./schema"
import view from "./view.html"

/** A self-contained HTML page that shows the canvas. */
export function renderCanvas(document: CanvasDocument) {
  // `<` is escaped so no value can end the data element.
  const data = JSON.stringify(document).replaceAll("<", "\\u003c")
  return view.replace("__CANVAS_DATA__", () => data)
}
