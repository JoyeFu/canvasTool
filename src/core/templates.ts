import { z } from "zod"
import weekly from "../../examples/sample.json"
import architecture from "../../examples/architecture.json"
import release from "../../examples/release.json"
import { CanvasDocument } from "./schema"

const review={
  title:"代码审查 · 示例",source:"示例代码及问题，不代表当前项目",
  blocks:[
    {type:"callout",tone:"warning",title:"空输入会导致异常",text:"读取首项前先处理空数组，并增加边界测试。"},
    {type:"diff",text:"- return items[0].name\\n+ return items[0]?.name ?? '未命名'"},
    {type:"table",columns:["验证项","期望结果"],rows:[["空数组","未命名"],["首项存在","返回原始名称"]]},
  ],
}
const testing={
  title:"回归测试 · 示例",source:"模拟执行记录",
  blocks:[{type:"testReport",title:"同步模块",runId:"sample-01",cases:[
    {id:"a",name:"新建同步任务",suite:"接口",status:"passed",durationMs:42},
    {id:"b",name:"离线重连",suite:"集成",status:"failed",durationMs:5010,log:"等待重试事件超时"},
    {id:"c",name:"设备切换",suite:"集成",status:"skipped",log:"依赖前置步骤完成"},
  ]}],
}
const comparison={
  title:"方案对比 · 示例",source:"假设数据，实际使用前需替换",
  blocks:[
    {type:"table",columns:["指标","全量同步","增量同步"],rows:[["单次传输量（MB）",50,8],["额外存储（MB）",0,12],["冲突处理","覆盖","按版本合并"]]},
    {type:"chart",title:"传输量",kind:"bar",unit:"MB",labels:["首次","第二次","第三次"],series:[
      {name:"全量",values:[50,50,50]},{name:"增量",values:[50,8,6]}]},
    {type:"text",text:"首次传输量相同，后续同步的收益取决于数据变化比例。"},
  ],
}
const dashboard={
  title:"构建看板 · 示例",source:architecture.source,blocks:[architecture.blocks[0]],
}
const templates={weekly,architecture,release,review,testing,comparison,dashboard}
export const templateName=z.enum(["weekly","architecture","release","review","testing","comparison","dashboard"])
export function getTemplate(name?:z.infer<typeof templateName>) {
  if(!name) return Object.entries(templates).map(([key,doc])=>({name:key,title:doc.title,blocks:doc.blocks.map(b=>b.type)}))
  return CanvasDocument.parse(templates[name])
}
