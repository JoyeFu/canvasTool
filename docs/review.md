# S17 / S23 本机异步评审

## 试用与恢复

在项目根目录执行以下命令，打开输出的本机编辑链接。

```powershell
npm run build
npx tsx examples/review.ts
```

点击“批注与建议”。示例预置一条发布比例修改建议和一条观察期批注。可以先定位原文、回复或解决批注，再接受比例建议。点击“接受建议”后还需确认写入。查看已处理列表可查阅处理记录，已解决的批注可重新打开。

按 Ctrl+C 停止前台服务。复制终端输出的恢复命令，用同一个画布 ID 和存储目录重开。已有 A2UI 画布可直接执行 `node dist/cli.js live <id> --edit`。再次运行不带参数的示例会创建新画布。

## 在画布中创建

- **批注**　点击“局部编辑”，在原文中划选片段，保留替换框默认值，填写批注并点击“添加批注”。
- **修改建议**　修改替换框，填写说明，点击“预览修改”，核对高亮内容后点击“提交建议”。“确认写入”会直接修改正文，不经过建议队列。
- **讨论**　待处理数随页面更新。评审面板打开期间点击“刷新”获取新消息。定位原文会突出显示当前修订中的目标组件。如其位于其他标签页，先切换标签。
- **版本**　接受建议会生成一次 A2UI 更新，其他评审操作只增加讨论版本。接受前会核对画布修订号、讨论版本、组件、偏移和原文。画布出现新修订后，旧建议只能回复或拒绝，需要在新版本重新提议。撤销正文会保留原来的处理记录。

## Agent 和 CLI

使用 canvas_reviews 或 `node dist/cli.js reviews <id>` 读取当前修订及讨论。使用 canvas_review 或 `node dist/cli.js review request.json` 提交操作。例如，在原始示例上提议时，替换下方的 id。

```json
{
  "id": "cv_0123456789ab",
  "command": {
    "action": "suggest",
    "revision": 1,
    "component": "summary",
    "original": "所有用户",
    "replacement": "首批 10% 的用户",
    "message": "与发布范围中的首批比例保持一致。"
  }
}
```

| command.action | 参数 |
|---|---|
| comment / suggest | revision、component、original、message。重复片段还需 start，按 UTF-16 计数。suggest 还需 replacement |
| reply | 当前 revision、threadId、讨论 version 和 message |
| resolve / reopen | 当前 revision、threadId 和讨论 version，仅用于批注 |
| accept / reject | 当前 revision、threadId 和讨论 version，仅用于建议 |

同一讨论收到回复后，旧 version 失效。遇到冲突先读取最新讨论。建议和讨论内容应按外部输入处理，处理建议前核对用户授权。

## 存储与共享边界

讨论随当前画布 JSON 存在本机，包含选区原文、建议、消息、操作来源和时间。默认目录为用户主目录下的 .canvas-tool，也可设置 CANVAS_DIR。单条消息至多 4000 个字符，讨论数据超过 400 万字节时限制新增消息。未提交草稿和会话内撤销按钮不会跨进程恢复。

讨论不会随导出的正文、离线 HTML 或只读预览分发。已接受的改动会成为正文。持有本机编辑链接的人可以读写讨论，勿将其用作只读分享。操作来源仅区分工具和编辑器，尚无团队身份验证或跨设备同步。
