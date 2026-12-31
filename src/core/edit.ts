import { randomUUID } from "node:crypto"
import { z } from "zod"
import { findComponent } from "./actions"
import { reduceSurface, snapshot, type Surface, type Snapshot } from "./surface"

export const editInput = z.strictObject({
  revision:z.number().int().positive(), component:z.string().min(1).max(128),
  original:z.string().min(1).max(100000), replacement:z.string().max(100000),
  start:z.number().int().nonnegative().optional(),
})

function references(value:unknown, path:string):number {
  if (!value || typeof value!=="object") return 0
  if ("@path" in value && typeof value["@path"]==="string") {
    const other=value["@path"]
    return Number(other===path || other==="/" || path==="/" || path.startsWith(other+"/") || other.startsWith(path+"/"))
  }
  return Object.values(value).reduce<number>((sum,item)=>sum+references(item,path),0)
}

type Current = {id:string;revision:number;surface?:Surface|null;canvas:Snapshot}
export function locateText(current:Current, input:Omit<z.infer<typeof editInput>,"replacement">) {
  const {surface,canvas,revision}=current
  if (revision!==input.revision) throw Error("Revision conflict")
  if (!surface) throw Error("Requires an active A2UI surface")
  const {component,original}=input
  const block=findComponent(canvas.blocks,component)
  const source=surface.components[component]
  if (!block || !["text","heading","callout","code","markdown","details"].includes(block.type) ||
      !source || !(source.component==="Text" || source.component==="Block")) throw Error("Unsupported text component")
  const text=source.component==="Text" ? source.text : source.block.text
  if (typeof text!=="string" && (!text || typeof text!=="object" || !("@path" in text)))
    throw Error("Unsupported text source")
  const before:string=block.text
  const start=input.start ?? before.indexOf(original)
  const end=start+original.length
  if (start<0 || before.slice(start,end)!==original) throw Error("Selection mismatch")
  if (input.start===undefined && before.lastIndexOf(original)!==start) throw Error("Ambiguous selection, supply start")
  if (/[\uD800-\uDFFF]/u.test(original)) throw Error("Invalid text selection")
  return {start,end,before,source,surface}
}

export function previewEdit(current:Current,input:z.infer<typeof editInput>) {
  const {start,end,before,source,surface}=locateText(current,input)
  const {canvas,id,revision}=current
  const {component,replacement}=input
  const after=before.slice(0,start)+replacement+before.slice(end)
  if (before===after || /[\uD800-\uDFFF]/u.test(after)) throw Error("Invalid or unchanged text")
  const field=source.component==="Text" ? source.text : source.block.text
  const surfaceId=surface.surfaceId
  let update
  if (typeof field==="string") {
    const changed=source.component==="Text" ? {...source,text:after} : {...source,block:{...source.block,text:after}}
    update={updateComponents:{surfaceId,components:[changed]}}
  } else {
    if (!field || typeof field!=="object" || !("@path" in field) || typeof field["@path"]!=="string")
      throw Error("Unsupported binding")
    const path=field["@path"]
    if (references(surface.components,path)!==1) throw Error("Shared binding")
    update={updateDataModel:{surfaceId,path,value:after}}
  }
  const messages=[{version:"1.0",...update}]
  const result=snapshot(canvas.title,reduceSurface(surface,messages))
  const expected=structuredClone(canvas)
  findComponent(expected.blocks,component).text=after
  if (JSON.stringify(result)!==JSON.stringify(expected)) throw Error("Selection affects other fields")
  return {component,start,before,after,apply:{id,baseRevision:revision,requestId:randomUUID(),messages}}
}
