import type { Snapshot } from "./surface"

type Change = { kind:"added"|"removed"|"changed"; path:string; before?:string; after?:string }

/** Compare rendered content only. Keep unbound model values out of exported reports. */
export function compareSnapshots(before: Snapshot, after: Snapshot, from: number, to: number) {
  const changes: Change[] = []
  const counts = { added:0, removed:0, changed:0 }
  function excerpt(value: unknown) {
    if (value === undefined) return undefined
    const text = JSON.stringify(value)
    return text.length > 320 ? text.slice(0,317) + "…" : text
  }
  function record(path: string, a: unknown, b: unknown) {
    const kind = a === undefined ? "added" : b === undefined ? "removed" : "changed"
    counts[kind]++
    if (changes.length < 200) changes.push({kind,path,before:excerpt(a),after:excerpt(b)})
  }
  function visit(path: string, a: any, b: any) {
    if (a === b) return
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) {
      record(path,a,b)
      return
    }
    if (Array.isArray(a)) {
      const keyed = (arr: any[]) => arr.every(x => typeof x?.id === "string") && new Set(arr.map(x=>x.id)).size === arr.length
      if (keyed(a) && keyed(b)) {
        const left = new Map(a.map(x=>[x.id,x]))
        const right = new Map<string,any>(b.map((x:any)=>[x.id,x]))
        const original = [...left.keys()].filter(id=>right.has(id))
        const next = [...right.keys()].filter(id=>left.has(id))
        if (original.some((id,i)=>id!==next[i])) record(path+"/@order",original,next)
        for (const id of new Set([...left.keys(),...right.keys()]))
          visit(path+"[id="+JSON.stringify(id)+"]",left.get(id),right.get(id))
      } else for (let i=0;i<Math.max(a.length,b.length);i++) visit(path+"/"+i,a[i],b[i])
      return
    }
    for (const k of new Set([...Object.keys(a),...Object.keys(b)]))
      visit(path+"/"+k,Object.hasOwn(a,k)?a[k]:undefined,Object.hasOwn(b,k)?b[k]:undefined)
  }
  visit("",before,after)
  const total = counts.added + counts.removed + counts.changed
  const labels = {added:"新增",removed:"删除",changed:"修改"}
  const canvas = {
    title: after.title + " · v" + from + " → v" + to,
    description: total ? "共 " + total + " 处变更，展示前 " + changes.length + " 处。单项超过 320 字符时截断。" : "两个版本的展示内容一致。",
    blocks: [
      {type:"stats",items:(Object.keys(counts) as (keyof typeof counts)[]).map(k=>({label:labels[k],value:counts[k]}))},
      {type:"table",columns:["类型","位置","原值","新值"],rows:changes.map(c=>[labels[c.kind],c.path,c.before ?? "—",c.after ?? "—"])},
    ],
  }
  return { from, to, counts, changes, truncated:total > changes.length, canvas }
}
