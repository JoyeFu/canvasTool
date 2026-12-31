import { z } from "zod"

const name = z.string().trim().min(1).max(160)
const distinct = (list:string[]) => new Set(list).size === list.length
const headings = z.array(name).min(1).max(80).refine(distinct,"Duplicate axis label")

export const heatmap = z.object({
  type:z.literal("heatmap"),title:name,unit:name.optional(),columns:headings,rows:headings,
  values:z.array(z.array(z.number().nullable()).max(80)).max(80),
}).refine(b=>b.rows.length===b.values.length && b.values.every(r=>r.length===b.columns.length),"Heatmap dimensions do not match")

const activity = z.object({
  id:name,label:name,start:z.iso.date(),end:z.iso.date(),owner:name.optional(),
  progress:z.number().min(0).max(100),dependsOn:z.array(name).max(200).optional(),
})
export const gantt = z.object({
  type:z.literal("gantt"),title:name,tasks:z.array(activity).min(1).max(200),
}).superRefine((b,ctx)=>{
  const tasks=new Map(b.tasks.map(t=>[t.id,t]))
  const active=new Set<string>(), seen=new Set<string>()
  function visit(id:string):boolean {
    if (seen.has(id)) return true
    const t=tasks.get(id)
    if (!t || active.has(id)) return false
    active.add(id)
    for (const parent of t.dependsOn??[]) if (!visit(parent)) return false
    seen.add(id)
    active.delete(id)
    return true
  }
  if (tasks.size!==b.tasks.length) ctx.addIssue({code:"custom",message:"Duplicate task id"})
  for (const [i,t] of b.tasks.entries()) {
    if (t.start>t.end || !distinct(t.dependsOn??[]) || !visit(t.id)) {
      ctx.addIssue({code:"custom",path:["tasks",i],message:"Invalid date range, duplicate, missing or cyclic dependency"})
      break
    }
  }
})

// JSON text keeps the advertised tool schema finite, even for deeply nested input.
const payload = z.string().max(250000).superRefine((value,ctx)=>{
  let count=0
  function check(v:unknown,depth:number) {
    if (++count>5000 || depth>24) throw Error("JSON exceeds 5000 nodes or 24 levels")
    if (typeof v==="number" && !Number.isFinite(v)) throw Error("Non-finite JSON number")
    if (v && typeof v==="object") for (const child of Object.values(v)) check(child,depth+1)
  }
  try { check(JSON.parse(value),0) }
  catch(e) { ctx.addIssue({code:"custom",message:e instanceof SyntaxError?"Invalid JSON document":String(e)}) }
})
export const jsonTree = z.object({ type:z.literal("jsonTree"),title:name,json:payload })
export const apiView = z.object({
  type:z.literal("api"),title:name,method:z.enum(["GET","POST","PUT","DELETE","PATCH","HEAD","OPTIONS"]),
  path:z.string().trim().min(1).max(1000),status:z.number().int().min(100).max(599),
  request:payload.optional(),response:payload,previous:payload.optional(),
})
