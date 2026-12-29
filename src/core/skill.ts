import source from "../../skills/canvas/SKILL.md"

const [, frontmatter = "", body = source] = source.match(/^---\r?\n([^]*?)\r?\n---\r?\n([^]*)$/) ?? []

export const skill = {
  id: "canvas",
  name: "canvas",
  description: frontmatter.match(/^description:\s*(.+)$/m)?.[1]?.trim() ?? "",
  content: body.trim(),
  source,
}
