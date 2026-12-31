import MarkdownIt from "markdown-it"
import hljs from "highlight.js/lib/core"
import typescript from "highlight.js/lib/languages/typescript"
import javascript from "highlight.js/lib/languages/javascript"
import python from "highlight.js/lib/languages/python"
import json from "highlight.js/lib/languages/json"
import diff from "highlight.js/lib/languages/diff"

for (const [name, grammar] of Object.entries({ typescript, javascript, python, json, diff }))
  hljs.registerLanguage(name, grammar)
const md = new MarkdownIt({ html: false, linkify: false }).disable(["image"])
md.validateLink = (url) => /^https?:\/\//i.test(url)
md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
  tokens[i].attrSet("rel", "noopener noreferrer")
  tokens[i].attrSet("target", "_blank")
  return self.renderToken(tokens, i, opts)
}
window.technical = {
  markdown: (text) => md.render(text),
  highlight: (text, lang) => (hljs.getLanguage(lang) ? hljs.highlight(text, { language: lang }).value : null),
}
