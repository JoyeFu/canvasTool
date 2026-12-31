import mermaid from "mermaid"
mermaid.initialize({
  startOnLoad: false,
  securityLevel: "strict",
  htmlLabels: false,
  maxTextSize: 20000,
  maxEdges: 400,
  suppressErrorRendering: true,
})
let next = 0
window.drawDiagram = async (host, text) => {
  try {
    if (
      !/^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|mindmap|gantt|pie)\b/.test(
        text,
      ) ||
      /%%\s*\{|^\s*click\s|<\/?[a-z]|url\s*\(/im.test(text)
    )
      throw Error("Unsupported diagram")
    const { svg } = await mermaid.render("diagram" + ++next, text)
    const img = document.createElement("img")
    img.alt = "Mermaid diagram"
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
    host.replaceChildren(img)
  } catch {
    const fallback = document.createElement("pre")
    fallback.textContent = text
    host.replaceChildren("图表格式错误或不支持，已显示源码", fallback)
  }
}
