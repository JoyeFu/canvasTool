import { randomBytes } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { z } from "zod"
import { csvText,excelData,projectTable,type Dataset } from "./dataset"
import { renderCanvas } from "./render"
import { createStore } from "./store"
import type { Snapshot } from "./surface"

export const exportOptions = z.object({
  id:z.string(), table:z.number().int().positive().optional(),
  revision:z.number().int().positive().optional(),
  columns:z.array(z.string()).min(1).optional(),
  search:z.string().max(500).optional(),
  format:z.enum(["preview","xlsx","csv","html"]).default("preview"),
})
type Table = Dataset & {title?:string}
export function tablesIn(doc:Snapshot) {
  const tables:Table[]=[]
  function visit(blocks:Snapshot["blocks"]) {
    for (const b of blocks) {
      if (b.type==="table") tables.push(b)
      else if (b.type==="tabs") for(const tab of b.tabs) visit(tab.blocks)
      else if (b.type==="grid") for(const column of b.columns) visit(column)
      else if (b.children) visit(b.children)
    }
  }
  visit(doc.blocks)
  return tables
}
export async function exportData(input:z.input<typeof exportOptions>,directory?:string) {
  const options=exportOptions.parse(input)
  const {canvas,revision,filePath:source,id}=await createStore(directory).read(options.id)
  const tables=tablesIn(canvas)
  if (options.revision!==undefined && options.revision!==revision) throw Error("Revision conflict, current: "+revision)
  if (!options.table) {
    if (options.format!=="preview") throw Error("Select a table first")
    return {id,revision,tables:tables.map((t,i)=>({
      table:i+1,title:t.title,rows:t.rows.length,columns:projectTable({...t,rows:[]}).columns,
    }))}
  }
  const table=tables[options.table-1]
  if(!table)throw Error("Unknown table")
  if(options.columns && new Set(table.columns).size!==table.columns.length)throw Error("Ambiguous column names")
  const data=projectTable(table,options.columns?.map(c=>table.columns.indexOf(c)))
  const query=options.search?.toLowerCase()
  if(query)data.rows=data.rows.filter(row=>row.some(v=>String(v).toLowerCase().includes(query)))
  const meta={id,revision,table:options.table,columns:data.columns,rows:data.rows.length}
  if(options.format==="preview")return {...meta,preview:data.rows.slice(0,5)}
  if(options.revision===undefined)throw Error("Provide the preview revision to export")
  const filePath=path.join(path.dirname(source),id+"-v"+revision+"-t"+options.table+"-"+randomBytes(4).toString("hex")+"."+options.format)
  const bytes=options.format==="xlsx"? Buffer.from(await excelData(data)) :
    options.format==="csv"? Buffer.from(csvText(data)) : Buffer.from(renderCanvas({
      title:table.title || "Canvas",blocks:[{type:"table",...data}],
    }))
  await fs.writeFile(filePath,bytes,{flag:"wx"})
  return {...meta,filePath,url:pathToFileURL(filePath).href,bytes:bytes.length}
}
