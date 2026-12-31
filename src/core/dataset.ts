import writeXlsxFile, { type Row } from "write-excel-file/universal-single-thread"

export interface Dataset {
  columns:string[]
  rows:(number|string)[][]
  exportColumns?:string[]
}
export function projectTable(table:Dataset, selected?:number[]):Dataset {
  const allowed = table.exportColumns && new Set(table.exportColumns)
  if (allowed && (new Set(table.columns).size!==table.columns.length ||
    allowed.size!==table.exportColumns!.length || table.exportColumns!.some(c=>!table.columns.includes(c))))
    throw Error("Ambiguous export columns")
  const indexes=selected ?? table.columns.flatMap((c,i)=>!allowed || allowed.has(c) ? [i] : [])
  if (!indexes.length || indexes.length!==new Set(indexes).size || indexes.some(i=>
    !Number.isInteger(i) || i<0 || i>=table.columns.length || (allowed && !allowed.has(table.columns[i]))))
    throw Error("No columns selected, duplicate or restricted column")
  return {columns:indexes.map(i=>table.columns[i]),rows:table.rows.map(row=>indexes.map(i=>row[i]))}
}

export function csvText(table:Dataset) {
  function quote(value:number|string) {
    const raw=String(value)
    const safe=typeof value==="string" && /^[\s\x00-\x1f]*[=+@\-＝＋＠－]/.test(raw) ? "'"+raw : raw
    return '"'+safe.replaceAll('"','""')+'"'
  }
  return "\uFEFF"+[table.columns,...table.rows].map(row=>row.map(quote).join(",")).join("\r\n")
}

export async function excelData(table:Dataset) {
  if(table.rows.length>=1048576 || table.columns.length>16384) throw Error("Excel row or column limit exceeded")
  const widths=table.columns.map(()=>14)
  const data:Row[]=[table.columns,...table.rows].map((row,i)=>row.map((value,j)=>{
    const raw=String(value)
    if(raw.length>32767) throw Error("Excel cell exceeds 32767 characters")
    const width=raw.replace(/[^\x00-\x7f]/g,"xx").length
    widths[j]=Math.min(56,Math.max(widths[j],width+4))
    if(!i) return {type:String,value:raw,fontWeight:"bold" as const,backgroundColor:"#193858",color:"#FFFFFF",height:24}
    const style={backgroundColor:i%2?"#FFFFFF":"#F0F5FB",wrap:true}
    return typeof value==="number" ? {type:Number,value,...style} : {type:String,value,...style}
  }))
  return writeXlsxFile(data,{sheet:"Canvas",columns:widths.map(width=>({width})),stickyRowsCount:1,
    autoFilter:{from:{row:1,column:1},to:{row:data.length,column:widths.length}}}).toArrayBuffer()
}
