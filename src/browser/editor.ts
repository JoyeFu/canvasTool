type TextBlock = { id: string; type: string; text: string }
import type { EditorUI } from "./types"
import { reviewPanel } from "./review-panel"
export const canvasEditor = ({ el, revision }: EditorUI) => {
  const note = el("span", { role: "status" })
  const undo = el("button", { hidden: "" }, "撤销上次编辑")
  function markSaved(version: number) {
    note.textContent = "已保存 · v" + version
    undo.dataset.version = String(version)
    undo.dataset.action = "undo"
    undo.textContent = "撤销上次编辑"
    undo.hidden = false
  }
  const panel = reviewPanel({ el, revision, post, saved: markSaved })
  const toolbar = el("div", { class: "controls" }, [panel.trigger, note, undo])
  async function post(input: object, route = "edit") {
    const res = await fetch(route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    })
    if (res.status === 409)
      throw Error(
        route === "reviews" ? "画布或讨论已更新，请刷新后重试。" : "版本已变化或预览已失效，请重新打开编辑器。",
      )
    if (!res.ok) {
      const result = await res.json().catch(() => null)
      throw Error(
        result?.shared ? "此字段由多个组件共用，请通过 Agent 核对影响范围。" : "无法应用修改，请检查选区和内容长度。",
      )
    }
    return res.json()
  }
  undo.onclick = async () => {
    undo.disabled = true
    try {
      const saved = await post({ revision: Number(undo.dataset.version), [undo.dataset.action || "undo"]: true })
      note.textContent = (saved.redo ? "已撤销" : "已重做") + " · v" + saved.revision
      undo.dataset.version = saved.revision
      undo.dataset.action = saved.redo ? "redo" : "undo"
      undo.textContent = saved.redo ? "重做上次编辑" : "撤销上次编辑"
    } catch (e) {
      note.textContent = e instanceof Error ? e.message : String(e)
    } finally {
      undo.disabled = false
    }
  }
  function open(b: TextBlock, body: HTMLElement) {
    const base = revision()
    const dialog = el("dialog", { class: "export-dialog text-editor", "aria-label": "局部编辑" })
    const source = el("textarea", { readonly: "", rows: 5, "aria-label": "原文" })
    source.value = b.text
    const replacement = el("textarea", { rows: 4, "aria-label": "替换为", maxlength: 100000 })
    const scope = el("p")
    const feedback = el("p", { role: "status" })
    const diff = el("div")
    const preview = el("button", {}, "预览修改")
    const save = el("button", { hidden: "" }, "确认写入")
    const cancel = el("button", { onclick: () => dialog.close() }, "取消")
    const comment = el("textarea", {
      rows: 2,
      maxlength: 4000,
      "aria-label": "批注或建议说明",
      placeholder: "填写批注或建议说明",
    })
    const submit = el("button", {}, "添加批注")
    let start = 0,
      original: string,
      token: string | null = null,
      sequence = 0
    function selection() {
      // Map textarea offsets back to the stored CRLF string.
      function raw(index: number) {
        for (let i = 0; i < index; i++)
          if (b.text[i] === "\r" && b.text[i + 1] === "\n") {
            index++
            i++
          }
        return index
      }
      const offset = raw(start)
      return {
        revision: base,
        component: b.id,
        start: offset,
        original: b.text.slice(offset, raw(start + original.length)),
      }
    }
    submit.onclick = async () => {
      if (!comment.value.trim()) {
        feedback.textContent = "请先填写批注或建议说明。"
        return comment.focus()
      }
      const suggest = replacement.value !== original
      if (suggest && !token) {
        feedback.textContent = "请先预览修改，再提交建议。"
        return
      }
      const command: Record<string, unknown> = {
        ...selection(),
        message: comment.value,
        action: suggest ? "suggest" : "comment",
      }
      if (suggest) command.replacement = replacement.value
      dialog.inert = true
      dialog.oncancel = (e) => e.preventDefault()
      try {
        await post(command, "reviews")
        note.textContent = suggest ? "建议已提交，等待处理" : "批注已保存"
        dialog.close()
      } catch (e) {
        feedback.textContent = e instanceof Error ? e.message : String(e)
      } finally {
        dialog.inert = false
        dialog.oncancel = null
      }
    }
    function invalidate() {
      sequence++
      token = null
      save.hidden = true
      preview.hidden = false
      diff.replaceChildren()
      feedback.textContent = ""
      submit.textContent = original === replacement.value ? "添加批注" : "提交建议"
      preview.disabled = !original || original === replacement.value
    }
    function choose(index: number, text: string) {
      start = index
      original = text
      scope.textContent =
        text === source.value ? "编辑整段 · 可在原文中划选片段" : "已选片段 · " + text.length + " 个字符"
      replacement.value = text
      invalidate()
    }
    const selected = window.getSelection()
    const snippet = selected?.toString()
    const index =
      snippet && selected && body.contains(selected.anchorNode) && body.contains(selected.focusNode)
        ? source.value.indexOf(snippet)
        : -1
    if (snippet && index >= 0 && index === source.value.lastIndexOf(snippet)) choose(index, snippet!)
    else choose(0, source.value)
    source.onselect = () => {
      if (source.selectionStart !== source.selectionEnd)
        choose(source.selectionStart, source.value.slice(source.selectionStart, source.selectionEnd))
    }
    replacement.oninput = invalidate
    preview.onclick = async () => {
      const seq = ++sequence
      preview.disabled = true
      try {
        const input = selection()
        const { start: offset, original: raw } = input
        const result = await post({ ...input, replacement: replacement.value })
        if (seq !== sequence) return
        token = result.token
        const line = (text: string, length: number) =>
          el("div", { class: "edit-line" }, [
            text.slice(0, offset),
            el("mark", {}, text.slice(offset, offset + length)),
            text.slice(offset + length),
          ])
        diff.replaceChildren(
          el("strong", {}, "修改前"),
          line(result.before, raw.length),
          el("strong", {}, "修改后"),
          line(result.after, replacement.value.length),
        )
        preview.hidden = true
        save.hidden = false
        save.focus()
      } catch (e) {
        if (seq === sequence) feedback.textContent = e instanceof Error ? e.message : String(e)
      } finally {
        if (seq === sequence) preview.disabled = false
      }
    }
    save.onclick = async () => {
      if (!token) return
      dialog.inert = true
      save.disabled = cancel.disabled = replacement.disabled = source.disabled = true
      dialog.oncancel = (e) => e.preventDefault()
      try {
        const saved = await post({ revision: base, token })
        markSaved(saved.revision)
        dialog.close()
      } catch (e) {
        feedback.textContent = e instanceof Error ? e.message : String(e)
      } finally {
        dialog.inert = false
        save.disabled = cancel.disabled = replacement.disabled = source.disabled = false
        dialog.oncancel = null
      }
    }
    dialog.append(
      el("h2", {}, "局部编辑 · v" + base),
      scope,
      source,
      el("button", { onclick: () => choose(0, source.value) }, "改为编辑整段"),
      el("label", {}, ["替换为", replacement]),
      diff,
      comment,
      feedback,
      el("div", { class: "controls" }, [cancel, submit, preview, save]),
    )
    dialog.onclose = () => dialog.remove()
    document.body.append(dialog)
    dialog.showModal()
    replacement.focus()
  }
  function wrap(b: TextBlock, body: HTMLElement) {
    if (!["text", "heading", "callout", "markdown", "code", "details"].includes(b.type) || !b.text) return body
    const button = el(
      "button",
      { class: "edit-trigger", onmousedown: (e) => e.preventDefault(), onclick: () => open(b, body) },
      "局部编辑",
    )
    return el("div", { class: "edit-target" }, [body, button])
  }
  return { wrap, toolbar, count: panel.count }
}

window.canvasEditor = canvasEditor
