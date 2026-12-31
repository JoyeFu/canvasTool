import type { Thread } from "../core/reviews"
import type { EditorUI } from "./types"
export function reviewPanel({
  el,
  post,
  saved,
  revision,
}: EditorUI & {
  saved: (version: number) => void
  post: (input: object, route: string) => Promise<{ revision: number }>
}) {
  const trigger = el("button", { onclick: open }, "批注与建议")
  function count(n: number) {
    trigger.textContent = "批注与建议" + (n ? " · " + n + " 待处理" : "")
  }
  function open() {
    const dialog = el("dialog", { class: "export-dialog text-editor review-panel", "aria-label": "批注与建议" })
    const toggle = el("button", {}, "查看已处理")
    const message = el("p", { role: "status" })
    const list = el("div", { class: "column" })
    const drafts = new Map()
    let closed = false,
      busy = false
    const reload = el("button", { onclick: refresh }, "刷新")
    toggle.onclick = () => {
      closed = !closed
      refresh()
    }
    dialog.append(
      el("div", { class: "controls" }, [
        el("h2", {}, "批注与建议"),
        toggle,
        reload,
        el("button", { onclick: () => dialog.close() }, "关闭"),
      ]),
      message,
      list,
    )
    dialog.onclose = () => dialog.remove()
    document.body.append(dialog)
    dialog.showModal()
    refresh()
    async function refresh() {
      if (busy) return
      busy = toggle.disabled = reload.disabled = list.inert = true
      try {
        const response = await fetch("reviews", { cache: "no-store" })
        if (!response.ok) throw Error()
        const data: { threads: Thread[]; revision: number } = await response.json()
        const open = data.threads.filter((t) => t.state === "open").length
        count(open)
        toggle.textContent = closed ? "查看待处理" : "查看已处理"
        const rows = data.threads.filter((t) => (t.state !== "open") === closed)
        message.textContent = "v" + data.revision + " · " + (closed ? "已处理" : "待处理") + " " + rows.length + " 条"
        list.replaceChildren(...rows.map((t) => card(t, data.revision)))
      } catch {
        message.textContent = "无法加载评审记录，请重试。"
      } finally {
        busy = toggle.disabled = reload.disabled = list.inert = false
      }
    }
    function card(t: Thread, base: number) {
      const suggestion = t.replacement !== undefined
      const stale = base !== t.revision
      const state = { open: "待处理", accepted: "已接受", rejected: "已拒绝", resolved: "已解决" }
      const article = el("article", { class: "panel" }, [
        el(
          "strong",
          {},
          (suggestion ? "修改建议" : "批注") + " · " + t.component + " · v" + t.revision + " · " + state[t.state],
        ),
        el("div", { class: "review-quote" }, [el("small", {}, "原文"), t.original]),
        suggestion &&
          el("div", { class: "review-proposal" }, [el("small", {}, "建议改为"), t.replacement || "（删除所选内容）"]),
      ])
      const labels = {
        reply: "回复",
        resolve: "解决",
        reopen: "重新打开",
        accept: "接受建议",
        reject: "拒绝建议",
        suggest: "提出建议",
        comment: "添加批注",
      }
      for (const event of t.events) {
        article.append(
          el(
            "div",
            { class: "muted" },
            (event.actor === "agent" ? "工具" : "编辑器") +
              " · " +
              labels[event.action] +
              " · v" +
              event.revision +
              " · " +
              new Date(event.at).toLocaleString("zh-CN"),
          ),
        )
        if (event.message) article.append(el("div", { class: "review-message" }, event.message))
      }
      const reply = el("textarea", { rows: 2, maxlength: 4000, placeholder: "输入回复", "aria-label": "回复内容" })
      reply.value = drafts.get(t.threadId) || ""
      reply.oninput = () => drafts.set(t.threadId, reply.value)
      const buttons = el("div", { class: "controls" })
      const feedback = el("div", { role: "status" })
      function action(name: keyof typeof labels) {
        const button = el(
          "button",
          {
            onclick: async () => {
              if (busy) return
              if (name === "reply" && !reply.value.trim()) return reply.focus()
              if (name === "accept" && !button.dataset.confirm) {
                button.dataset.confirm = "true"
                button.textContent = "确认接受并写入"
                return
              }
              busy = toggle.disabled = reload.disabled = list.inert = true
              try {
                const result = await post(
                  {
                    action: name,
                    revision: base,
                    threadId: t.threadId,
                    version: t.version,
                    ...(name === "reply" && { message: reply.value }),
                  },
                  "reviews",
                )
                if (name === "accept") saved(result.revision)
                drafts.delete(t.threadId)
              } catch (e) {
                feedback.textContent = e instanceof Error ? e.message : String(e)
                return
              } finally {
                busy = toggle.disabled = reload.disabled = list.inert = false
              }
              await refresh()
            },
          },
          labels[name],
        )
        if (name === "accept" || name === "resolve") button.className = "primary"
        buttons.append(button)
      }
      if (!stale && revision() === base)
        buttons.append(
          el(
            "button",
            {
              onclick: () => {
                const node = Array.from(document.querySelectorAll<HTMLElement>("[data-component]")).find(
                  (n) => n.dataset.component === t.component,
                )
                if (!node?.getClientRects().length || revision() !== base) {
                  feedback.textContent = "请先打开对应标签页或刷新评审记录。"
                  return
                }
                dialog.close()
                node.scrollIntoView({ behavior: "smooth", block: "center" })
                node.animate(
                  [
                    { backgroundColor: "var(--fill)", outline: "2px solid var(--info)" },
                    { backgroundColor: "transparent", outline: "2px solid transparent" },
                  ],
                  1800,
                )
              },
            },
            "定位原文",
          ),
        )
      if (!closed) {
        if (stale) article.append(el("p", {}, "原文来自旧版本，请在当前版本重新核对。"))
        article.append(reply)
        action("reply")
        if (suggestion) {
          action("reject")
          if (!stale) action("accept")
        } else action("resolve")
      } else if (!suggestion) action("reopen")
      article.append(buttons, feedback)
      return article
    }
  }
  return { trigger, count }
}
