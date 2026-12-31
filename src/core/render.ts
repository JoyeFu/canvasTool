import type { Snapshot } from "./surface"
import view from "./view.html"

declare const DOWNLOAD_JS: string
declare const PLANNING_JS: string
declare const INSIGHTS_JS: string
declare const ENGINEERING_JS: string
declare const APP_JS: string
declare const TECHNICAL_JS: string
declare const DIAGRAM_JS: string

declare const VIEW_JS: string
declare const EDITOR_JS: string
/** A self-contained HTML page that shows the canvas. */
export function renderCanvas(document: Snapshot, liveRevision?: number | "app", actions: string[] = []) {
  // `<` is escaped so no value can end the data element.
  const data = JSON.stringify(document).replaceAll("<", "\\u003c")
  const template =
    typeof liveRevision !== "number"
      ? view
      : view
          .replace("default-src 'none';", "default-src 'none'; connect-src 'self';")
          .replace('data-revision="0"', 'data-revision="' + liveRevision + '"')
          .replace(
            'data-actions=""',
            () =>
              'data-actions="' +
              actions
                .filter((a) => ["submit", "retry", "cancel", "source", "rerun", "decision", "edit"].includes(a))
                .join(",") +
              '"',
          )
  const technical = liveRevision || /"type":"(code|markdown|diff)"/.test(data)
  const diagram = liveRevision || data.includes('"type":"mermaid"')
  const engineering = liveRevision || /"type":"(dependencyGraph|testReport)"/.test(data)
  const insights = liveRevision || /"type":"(screenshots|performance|trace|approval)"/.test(data)
  const planning = liveRevision || /"type":"(api|jsonTree|heatmap|gantt)"/.test(data)
  const downloads = liveRevision || /"type":"(table|api|performance|dashboard)"/.test(data)
  const scripts = [
    typeof liveRevision === "number" && actions.includes("edit") && EDITOR_JS,
    downloads && DOWNLOAD_JS,
    planning && PLANNING_JS,
    insights && INSIGHTS_JS,
    engineering && ENGINEERING_JS,
    liveRevision === "app" && APP_JS,
    technical && TECHNICAL_JS,
    diagram && DIAGRAM_JS,
  ]
    .filter(Boolean)
    .map((js) => "<script>" + js + "\n</script>")
    .join("")
  return template
    .replace("<!-- view -->", () => "<script>" + VIEW_JS + "\n</script>")
    .replace("<!-- libraries -->", () => scripts)
    .replace("__CANVAS_DATA__", () => data)
}
